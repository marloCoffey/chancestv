import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { controler } from './validate.mjs';
import { DATA } from './lib.mjs';

const fichier = readdirSync(DATA).find((f) => f.startsWith('tout-le-monde-veut-prendre-sa-place--') && f.endsWith('2026-10-24.json'));
const base = () => ({ ...JSON.parse(readFileSync(path.join(DATA, fichier), 'utf8')), verification: 'auto', confiance: {} });
const ctx = { emissionsConnues: new Set(['tout-le-monde-veut-prendre-sa-place']), aujourdHui: new Date('2026-12-13') };

test('une session saine est publiée', () => {
  assert.deepEqual(controler(base(), ctx), []);
});

test('un doute du modèle bloque', () => {
  assert.equal(controler(base(), { ...ctx, doutes: ['incohérence'] }).length, 1);
});

test('une confiance faible bloque', () => {
  const j = base();
  j.confiance = { 'remboursement.delai_jours': 0.5 };
  assert.match(controler(j, ctx)[0], /Confiance faible/);
});

test('dates incohérentes bloquent', () => {
  const j = base();
  j.date_fin = '2026-01-01';
  assert.ok(controler(j, ctx).some((r) => r.includes('précède')));
});

test('coût invraisemblable bloque', () => {
  const j = base();
  j.modes_participation[0].cout_eur = 99;
  assert.ok(controler(j, ctx).some((r) => r.includes('invraisemblable')));
});

test('nouvelle émission bloque', () => {
  assert.ok(controler(base(), { ...ctx, emissionsConnues: new Set() }).some((r) => r.includes('Nouvelle émission')));
});

test("une session relue par un humain n'est pas écrasée", () => {
  const existant = { ...base(), verification: 'humaine' };
  const j = base();
  j.lots[0].valeur_eur = 2500;
  assert.ok(controler(j, { ...ctx, existant }).some((r) => r.includes('déjà relue')));
});

test('format invalide bloque', () => {
  const j = base();
  delete j.chaine;
  assert.match(controler(j, ctx)[0], /Format invalide/);
});

test('une liste renvoyée en texte JSON est reconvertie', async () => {
  const { normaliser } = await import('./extract.mjs');
  const r = normaliser({ sessions: '[{"titre":"A","lots":"[{\\"valeur_eur\\":10}]"}]', doutes: 'Date de fin illisible' });
  assert.equal(r.sessions.length, 1);
  assert.equal(r.sessions[0].lots[0].valeur_eur, 10);
  assert.deepEqual(r.doutes, ['Date de fin illisible']);
});

test('coût : 2 SMS et tarif à la minute', async () => {
  const { corrigerCout } = await import('./extract.mjs');
  assert.equal(corrigerCout({ type: 'sms', cout_eur: 0.99, detail: '2 SMS, 0,99 €/SMS' }).cout_eur, 1.98);
  assert.equal(corrigerCout({ type: 'appel', cout_eur: 0.8, detail: '0,80 €/minute' }).cout_eur, null);
  assert.equal(corrigerCout({ type: 'sms', cout_eur: 1.98, detail: '2 SMS' }).cout_eur, 1.98);
});
