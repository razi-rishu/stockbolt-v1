# ZATCA test fixtures

`test-key.pem` and `test-cert.pem` are a throwaway secp256k1 key and a self-signed
certificate made for unit tests only (tests/unit/zatca-sign.test.ts). They are
not ZATCA certificates and sign nothing real. Real keys are made per company
at onboarding (Z3) and never stored in the repository.

`openssl-reference.csr` was made by openssl from `test-key.pem` and ZATCA's CSR template
(sandbox values); tests/unit/zatca-onboarding.test.ts checks our Node-built CSR matches it.

`test-key-ca-issued.pem` / `test-cert-ca-issued.pem` (2026-12-22): a throwaway
key and a certificate issued by a throwaway CA named like ZATCA's
(DC=local, DC=gov, DC=extgazt, CN=…), with a long serial whose top bit is set.
tests/unit/zatca-ec.test.ts reads it with our own code and with Node's
X509Certificate and checks both agree.
