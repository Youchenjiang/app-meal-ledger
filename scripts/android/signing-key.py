#!/usr/bin/env python3
"""Makes the key the test builds are signed with, from one secret.

Android installs a new version over an old one, and so keeps what was recorded,
only when both carry the same signature. The key is therefore worked out from
the repository secret ANDROID_SIGNING_SECRET, the same one every time, and
exists only while a build runs. Nothing of it is ever committed.

Usage: signing-key.py <folder>   writes key.pk8 and cert.pem into it
"""
import datetime
import hashlib
import os
import pathlib
import sys

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID

ORDER = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551
SHORTEST = 40

secret = os.environ.get("ANDROID_SIGNING_SECRET", "").strip()
if len(secret) < SHORTEST:
    sys.exit(f"ANDROID_SIGNING_SECRET is missing or shorter than {SHORTEST} characters. See docs/engineering/android-app.md.")

# Slow on purpose, so that a weak secret cannot be guessed from the public signature.
seed = hashlib.scrypt(secret.encode(), salt=b"com.youchenjiang.mealledger/test-signing/1", n=2**17, r=8, p=1, maxmem=2**28, dklen=48)
key = ec.derive_private_key(int.from_bytes(seed, "big") % (ORDER - 1) + 1, ec.SECP256R1())

name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "MealLedger test builds")])
utc = datetime.timezone.utc
# Every byte has to come out the same each time, the signature included.
cert = (
    x509.CertificateBuilder()
    .subject_name(name)
    .issuer_name(name)
    .public_key(key.public_key())
    .serial_number(1)
    .not_valid_before(datetime.datetime(2026, 1, 1, tzinfo=utc))
    .not_valid_after(datetime.datetime(2066, 1, 1, tzinfo=utc))
    .sign(key, hashes.SHA256(), ecdsa_deterministic=True)
)

folder = pathlib.Path(sys.argv[1])
folder.mkdir(parents=True, exist_ok=True)
folder.chmod(0o700)
key_file = folder / "key.pk8"
key_file.touch(mode=0o600)
key_file.write_bytes(key.private_bytes(serialization.Encoding.DER, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
(folder / "cert.pem").write_bytes(cert.public_bytes(serialization.Encoding.PEM))
print("Certificate SHA-256:", cert.fingerprint(hashes.SHA256()).hex())
