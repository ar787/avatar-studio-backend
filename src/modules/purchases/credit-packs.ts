/**
 * Store product IDs of the credit packs and the credits each one grants.
 * The backend decides what a purchase is worth, never the client.
 */
const CREDIT_PACKS: ReadonlyMap<string, number> = new Map([
  ['com.avatarstudio.credits.20', 20],
  ['com.avatarstudio.credits.60', 60],
  ['com.avatarstudio.credits.150', 150],
]);

export const creditsForProduct = (productId: string) =>
  CREDIT_PACKS.get(productId);
