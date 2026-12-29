import { describe, expect, it } from 'vitest';
import { creditsForProduct } from './credit-packs.js';

describe('creditsForProduct', () => {
  it.each([
    ['com.avatarstudio.credits.20', 20],
    ['com.avatarstudio.credits.60', 60],
    ['com.avatarstudio.credits.150', 150],
    ['pri_01mb1c944fa0wmrzs85ehv3mbm', 20],
    ['pri_01mb1c9jwvm197kkfy8tz5mn7m', 60],
    ['pri_01mb1ca2mfbw06hr70n4nm4ghn', 150],
    ['pri_01mb0sa6d13cjtstry096rwqcd', 20],
    ['pri_01mb0saed8vvbjgjgmr4gtbghr', 60],
    ['pri_01mb0sapag3qs8pbtqtw9cz1za', 150],
  ])('gives the credits of %s', (productId, credits) => {
    expect(creditsForProduct(productId)).toBe(credits);
  });

  it('does not know a product that is not a credit pack', () => {
    expect(creditsForProduct('com.avatarstudio.premium.monthly')).toBe(
      undefined,
    );
  });
});
