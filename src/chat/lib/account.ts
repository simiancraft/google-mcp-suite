/**
 * The Google account a Chat client acts as. No Chat method reports it, so the
 * client carries it: the address decides which member is the caller, and
 * whether the account is a consumer one decides what spaces.setup may be sent.
 */
export type ChatAccount = {
  /** The account's own address, lowercased. */
  email: string;
  /** True for a consumer account, false for one a Workspace organization manages. */
  consumer: boolean;
};

/** A Gmail address, lowercased; the capture is its username. No Workspace organization can hold one. */
const GMAIL_ADDRESS = /^(.*)@(?:gmail|googlemail)\.com$/;

/**
 * The account behind an address. A consumer account is recognized by its
 * gmail.com or googlemail.com address, which no Workspace organization can
 * hold; any other domain is taken as a Workspace organization.
 */
export function chatAccount(email: string): ChatAccount {
  const address = email.toLowerCase();
  return { email: address, consumer: GMAIL_ADDRESS.test(address) };
}

/**
 * The key two addresses share when they name one person, used to compare
 * them and never sent. Case never matters. In a Gmail address the dots in the
 * username do not matter either, and googlemail.com is gmail.com. On every
 * other domain, a Workspace organization's included, dots tell two people
 * apart and are kept.
 */
export function personKey(email: string): string {
  const address = email.toLowerCase();
  const username = GMAIL_ADDRESS.exec(address)?.[1];
  return username === undefined ? address : `${username.replace(/\./g, '')}@gmail.com`;
}
