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

/**
 * The account behind an address. A consumer account is recognized by its
 * gmail.com or googlemail.com address, which no Workspace organization can
 * hold; any other domain is taken as a Workspace organization.
 */
export function chatAccount(email: string): ChatAccount {
  const address = email.toLowerCase();
  return { email: address, consumer: /@(gmail|googlemail)\.com$/.test(address) };
}
