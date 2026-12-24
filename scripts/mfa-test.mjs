// Uji bantuan 2FA (src/lib/mfa.ts) tanpa jaringan.
import assert from "node:assert/strict";
import {
  MFA_VERIFY_PATH,
  hasVerifiedTotp,
  mfaVerifyHref,
  needsMfaChallenge,
  safeMfaNext,
} from "../src/lib/mfa.ts";

let checks = 0;

function check(name, fn) {
  fn();
  checks += 1;
  console.log(`PASS  ${name}`);
}

check("hasVerifiedTotp hanya menerima TOTP terverifikasi", () => {
  assert.equal(hasVerifiedTotp(null), false);
  assert.equal(hasVerifiedTotp({ factors: [] }), false);
  assert.equal(
    hasVerifiedTotp({
      factors: [{ factor_type: "totp", status: "unverified" }],
    }),
    false
  );
  assert.equal(
    hasVerifiedTotp({
      factors: [{ factor_type: "phone", status: "verified" }],
    }),
    false
  );
  assert.equal(
    hasVerifiedTotp({
      factors: [{ factor_type: "totp", status: "verified" }],
    }),
    true
  );
});

check("needsMfaChallenge hanya saat aal1 menuju aal2", () => {
  assert.equal(needsMfaChallenge(null), false);
  assert.equal(
    needsMfaChallenge({ currentLevel: "aal1", nextLevel: "aal1" }),
    false
  );
  assert.equal(
    needsMfaChallenge({ currentLevel: "aal2", nextLevel: "aal2" }),
    false
  );
  assert.equal(
    needsMfaChallenge({ currentLevel: "aal1", nextLevel: "aal2" }),
    true
  );
  assert.equal(
    needsMfaChallenge({ currentLevel: null, nextLevel: "aal2" }),
    true
  );
});

check("safeMfaNext menjaga tujuan internal dan menolak loop/keluar", () => {
  assert.equal(safeMfaNext(null), "/dashboard");
  assert.equal(safeMfaNext("/"), "/dashboard");
  assert.equal(safeMfaNext("//evil.example"), "/dashboard");
  assert.equal(safeMfaNext("/\\evil.example"), "/dashboard");
  assert.equal(safeMfaNext("https://evil.example"), "/dashboard");
  assert.equal(safeMfaNext("/verifikasi-2fa"), "/dashboard");
  assert.equal(safeMfaNext("/verifikasi-2fa?next=/orders"), "/dashboard");
  assert.equal(safeMfaNext("/login"), "/dashboard");
  assert.equal(safeMfaNext("/atur-ulang-sandi"), "/dashboard");
  assert.equal(safeMfaNext("/auth/callback?code=x"), "/dashboard");
  assert.equal(
    safeMfaNext("/organization?tab=members&status=active"),
    "/organization?tab=members&status=active"
  );
});

check("mfaVerifyHref menyembunyikan tujuan bawaan dan meng-encode next", () => {
  assert.equal(mfaVerifyHref("/dashboard"), MFA_VERIFY_PATH);
  assert.equal(mfaVerifyHref(null), MFA_VERIFY_PATH);
  assert.equal(
    mfaVerifyHref("/orders?status=menunggu"),
    `${MFA_VERIFY_PATH}?next=%2Forders%3Fstatus%3Dmenunggu`
  );
  assert.equal(mfaVerifyHref("//evil.example"), MFA_VERIFY_PATH);
});

console.log(`\n2FA LULUS — ${checks} pemeriksaan`);
