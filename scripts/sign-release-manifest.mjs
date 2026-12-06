#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Generates an Ed25519 release/lease signing keypair OR signs a packaged MSI metadata file
 * using an offline PEM private key (never stored inside the repository or Agent binary).
 *
 * Usage:
 *   node scripts/sign-release-manifest.mjs keygen
 *   node scripts/sign-release-manifest.mjs sign <metadata.json> <private-key.pem>
 */
const [, , command, arg1, arg2] = process.argv;

if (command === 'keygen') {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const spkiDerB64 = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const pkcs8Pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const pkcs8DerB64 = privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64');

  console.log('=== Ed25519 Public Key (SPKI Base64 — Safe for Agent appsettings.json) ===');
  console.log(spkiDerB64);
  console.log('\n=== Ed25519 Private Key (PKCS8 Base64 — Cloudflare LEASE_ED25519_PRIVATE_KEY secret) ===');
  console.log(pkcs8DerB64);
  console.log('\n=== Ed25519 Private Key (PEM — Store Offline / GitHub Actions Secret Only) ===');
  console.log(pkcs8Pem);
  process.exit(0);
}

if (command === 'sign' && arg1 && arg2) {
  const metaPath = path.resolve(arg1);
  const keyPath = path.resolve(arg2);
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8').replace(/^\uFEFF/, ''));
  const privatePem = fs.readFileSync(keyPath, 'utf8');

  const canonical = `${meta.version}|${meta.channel}|${meta.fileName}|${String(meta.sha256Checksum).toLowerCase()}|${meta.minOsVersion}`;
  const sig = crypto.sign(null, Buffer.from(canonical, 'utf8'), privatePem);

  meta.canonicalPayload = canonical;
  meta.signatureAlgorithm = 'Ed25519';
  meta.signatureBase64 = sig.toString('base64');

  fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));
  console.log(`Signed release manifest written to ${metaPath}`);
  process.exit(0);
}

console.error('Usage:\n  node scripts/sign-release-manifest.mjs keygen\n  node scripts/sign-release-manifest.mjs sign <metadata.json> <private-key.pem>');
process.exit(1);
