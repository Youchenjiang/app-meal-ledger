export type LocalAccount = {
  id: string;
  name: string;
  currency: string;
  accountType?: string;
  allowNegativeBalance?: boolean;
  /** When the user stopped using it. Its entries and balance stay. */
  closedAt?: string;
};

/** The accounts to offer for an entry: those in use, and the ones it already names. */
export function accountsToOffer<T extends { name: string; closedAt?: string }>(accounts: readonly T[], ...chosen: string[]): T[] {
  return accounts.filter((account) => !account.closedAt || chosen.includes(account.name));
}

export function createLocalAccount(
  name: string,
  currency: string,
  id: string,
  accountType?: string,
  allowNegativeBalance?: boolean,
): LocalAccount | null {
  const normalizedName = name.trim();

  if (!normalizedName || !currency.trim()) {
    return null;
  }

  return {
    id,
    name: normalizedName,
    currency: currency.trim(),
    ...(accountType ? { accountType: accountType.trim() } : {}),
    ...(allowNegativeBalance === undefined ? {} : { allowNegativeBalance }),
  };
}
