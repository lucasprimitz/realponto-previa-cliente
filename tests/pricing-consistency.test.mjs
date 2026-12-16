import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, writeFile, rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import os from 'node:os';
import {checkPricingSync} from '../scripts/check-pricing-sync.mjs';
import {contactPricing, exportContactPricing, CANONICAL_PRICING} from '../scripts/export-contact-pricing.mjs';
import {applyPricingCatalog, getPricingCatalog} from '../dist/quote.mjs';
import {calculateCustomerQuote} from '../customer-preview/customer-model.mjs';

test('navegador e servidor têm customer-service/pricing.json como origem', async () => assert.equal(await checkPricingSync(), true));

test('tabela antiga altera base, banco, escala, campanha e pacotes, mas não reativa o acréscimo Secullum', t => {
  const original = getPricingCatalog();
  t.after(() => applyPricingCatalog(original));
  const changed = structuredClone(contactPricing());
  changed.pricing = {baseCents: 90000, perScheduleCents: 3000, perEmployeeCents: 250, bankHoursPercent: 20, workScalePercent: 5, secullumPercent: 12};
  changed.campaign = {discountPercent: 25, deadlineISO: '2027-02-01', deadlineLabel: '01/02/2027', timeZone: 'America/Sao_Paulo'};
  changed.schedules = [12, 24]; changed.employees = [30, 60];
  applyPricingCatalog(changed);
  // R$ 1.335,00 de base + 20% de banco + 5% de escala. Os 12% legados não se aplicam.
  for (const system of ['secullum-offline', 'secullum-rh', 'rhid', 'iponto']) {
    const input = {system, schedules:12, employees:30, bankHours:true, workScale:true};
    const quote = calculateCustomerQuote(input, new Date('2027-01-01T12:00:00Z'));
    assert.equal(quote.totalBeforeDiscountCents, 166875);
    assert.equal(quote.discountCents, 41719);
    assert.equal(quote.cents, 125156);
    assert.equal(calculateCustomerQuote(input, new Date('2027-02-02T12:00:00Z')).cents, 166875);
  }
  assert.equal(calculateCustomerQuote({system:'rhid',schedules:10,employees:20}).status, 'incomplete');
});

test('exportação lê a tabela canônica e não aceita sobrescrever a fonte', async t => {
  await assert.rejects(exportContactPricing(), /destino diferente/);
  await assert.rejects(exportContactPricing(fileURLToPath(CANONICAL_PRICING)), /destino diferente/);
  const directory = await mkdtemp(path.join(os.tmpdir(), 'realponto-catalog-test-'));
  t.after(() => rm(directory, {recursive:true,force:true}));
  const target = path.join(directory, 'copy.json');
  await exportContactPricing(target);
  assert.deepEqual(contactPricing(target), contactPricing());
  const bad = structuredClone(contactPricing()); bad.systems[0].secullum = false;
  await writeFile(target, JSON.stringify(bad));
  assert.throws(() => contactPricing(target), /Sistemas/);
});
