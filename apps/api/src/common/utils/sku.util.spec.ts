// Run: npx tsx src/common/utils/sku.util.spec.ts  (a plain assert script; the API has no test runner)
import assert from 'node:assert/strict';
import { skuPrefix, slugifySku, variantSkuSuffix } from './sku.util';

assert.equal(slugifySku('Émeraude / XL'), 'EMERAUDE-XL');
assert.equal(skuPrefix('T-shirt coton'), 'TSH');
assert.equal(skuPrefix('Huile d’olive extra vierge 1 L'), 'HUI');
assert.equal(skuPrefix('عباية كلاسيكية'), 'P');
assert.equal(skuPrefix('7Up'), 'UP');
assert.equal(variantSkuSuffix({ name: 'Blanc / M', color: 'Blanc', size: 'M' }), 'BLA-M');
assert.equal(variantSkuSuffix({ name: 'Oud 50 ml', size: '50 ml' }), '50-ML');
assert.equal(variantSkuSuffix({ name: 'Bouteille' }), 'BOUTEILLE');
assert.equal(variantSkuSuffix({ name: 'أسود / L', color: 'أسود', size: 'L' }), 'L');
assert.equal(variantSkuSuffix({ name: 'أسود' }), '');
console.log('sku.util ok');
