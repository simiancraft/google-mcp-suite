// Exhaustive partial-data probe of the shared membership projection.
//
// Builds every combination of present, null, absent, known, and unknown values a
// REST Membership can carry in the fields the projection reads, projects each
// one, and checks that (a) the result parses through the Membership entity
// unchanged, and (b) each output field follows from its input field by the
// rule stated beside it. Nothing here talks to a network.
//
// Run from the repository root:  bun run <this file, copied to the repository root>
import type { chat_v1 } from '@googleapis/chat';
import { Membership } from './src/chat/entities/Membership.js';
import { projectMembership } from './src/chat/lib/membership.js';

const ABSENT = Symbol('absent');
type Opt<T> = T | null | typeof ABSENT;
const put = <K extends string, V>(key: K, value: Opt<V>) => (value === ABSENT ? {} : { [key]: value });

const STATES: Opt<string>[] = [ABSENT, null, 'MEMBERSHIP_STATE_UNSPECIFIED', 'JOINED', 'INVITED', 'NOT_A_MEMBER', 'A_NEW_STATE'];
const ROLES: Opt<string>[] = [ABSENT, null, 'MEMBERSHIP_ROLE_UNSPECIFIED', 'ROLE_MEMBER', 'ROLE_MANAGER', 'ROLE_ASSISTANT_MANAGER', 'ROLE_A_NEW_ROLE', 'ROLE_ROLE_MEMBER'];
const NAMES: Opt<string>[] = [ABSENT, null, 'users/1'];
const DISPLAY: Opt<string>[] = [ABSENT, null, 'Ada'];
const EMAILS: Opt<string>[] = [ABSENT, null, 'ada@example.org'];
const TYPES: Opt<string>[] = [ABSENT, null, 'TYPE_UNSPECIFIED', 'HUMAN', 'BOT', 'A_NEW_TYPE'];
const GROUPS: Opt<chat_v1.Schema$Group>[] = [ABSENT, null, {}, { name: null }, { name: 'groups/G1' }];

const members: Opt<chat_v1.Schema$User>[] = [ABSENT, null];
for (const name of NAMES)
  for (const displayName of DISPLAY)
    for (const email of EMAILS)
      for (const type of TYPES)
        members.push({ ...put('name', name), ...put('displayName', displayName), ...put('email', email), ...put('type', type) });

const ROLE_OUT: Record<string, string> = { ROLE_MEMBER: 'MEMBER', ROLE_MANAGER: 'MANAGER', ROLE_ASSISTANT_MANAGER: 'ASSISTANT_MANAGER' };
const str = (v: unknown) => (typeof v === 'string' ? v : undefined);

let cases = 0;
const failures: string[] = [];
const seen = { state: new Set<string>(), role: new Set<string>(), userType: new Set<string>() };
for (const state of STATES)
  for (const role of ROLES)
    for (const member of members)
      for (const groupMember of GROUPS) {
        cases++;
        const input = { ...put('state', state), ...put('role', role), ...put('member', member), ...put('groupMember', groupMember) } as chat_v1.Schema$Membership;
        const out = projectMembership(input);
        const fail = (why: string) => failures.push(`${why}: ${JSON.stringify(input)} -> ${JSON.stringify(out)}`);
        const parsed = Membership.safeParse(out);
        if (!parsed.success) { fail('does not parse through Membership'); continue; }
        if (JSON.stringify(parsed.data) !== JSON.stringify(out)) fail('parsing changed the projection');
        // state: JOINED and INVITED pass; everything else, NOT_A_MEMBER included, is absent.
        if (out.state !== (state === 'JOINED' || state === 'INVITED' ? state : undefined)) fail('state rule');
        // role: the three concrete REST roles lose ROLE_; everything else is absent.
        if (out.role !== (typeof role === 'string' ? ROLE_OUT[role] : undefined)) fail('role rule');
        // groupId: the group's resource name when it has one.
        const g = typeof groupMember === 'object' && groupMember !== null ? str(groupMember.name) : undefined;
        if (out.groupId !== g) fail('groupId rule');
        // member: present exactly when REST sent one; its fields follow the User rules.
        const m = typeof member === 'object' && member !== null ? member : undefined;
        if ((out.member === undefined) !== (m === undefined)) fail('member presence rule');
        if (m && out.member) {
          if (out.member.userId !== str(m.name)) fail('userId rule');
          if (out.member.displayName !== str(m.displayName)) fail('displayName rule');
          if (out.member.email !== (m.type === 'HUMAN' ? str(m.email) : undefined)) fail('email rule');
          const t = m.type === 'BOT' ? 'APP' : m.type === 'HUMAN' ? 'HUMAN' : undefined;
          if (out.member.userType !== t) fail('userType rule');
          if (out.member.userType) seen.userType.add(out.member.userType);
        }
        if (out.state) seen.state.add(out.state);
        if (out.role) seen.role.add(out.role);
      }

console.log(`inputs projected: ${cases}`);
console.log(`member shapes: ${members.length}; states: ${STATES.length}; roles: ${ROLES.length}; group shapes: ${GROUPS.length}`);
console.log(`output values seen: state ${[...seen.state].sort()}; role ${[...seen.role].sort()}; userType ${[...seen.userType].sort()}`);
console.log(`failures: ${failures.length}`);
for (const f of failures.slice(0, 20)) console.log(`  ${f}`);
process.exit(failures.length ? 1 : 0);
