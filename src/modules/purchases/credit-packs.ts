/**
 * Store product IDs of the credit packs and the credits each one grants.
 * The backend decides what a purchase is worth, never the client.
 * For Paddle, RevenueCat uses the price ID as the product ID.
 */
const CREDIT_PACKS: ReadonlyMap<string, number> = new Map([
  ['com.avatarstudio.credits.20', 20],
  ['com.avatarstudio.credits.60', 60],
  ['com.avatarstudio.credits.150', 150],
  // Paddle test account
  ['pri_01mb0sa6d13cjtstry096rwqcd', 20],
  ['pri_01mb0saed8vvbjgjgmr4gtbghr', 60],
  ['pri_01mb0sapag3qs8pbtqtw9cz1za', 150],
]);

export const creditsForProduct = (productId: string) =>
  CREDIT_PACKS.get(productId);
