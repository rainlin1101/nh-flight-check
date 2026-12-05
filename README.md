# Pre check

Pre check records SEC numbers for an NH flight and checks each number against the list stored in that browser.

## Vercel

Import this repository into Vercel using its Express integration. The repository root is the project root. Vercel installs the locked dependencies and the postinstall script builds the shared server handler.

Set these server-only environment variables before deploying:

| Variable | Value |
| --- | --- |
| `PRECHECK_SIGNING_KEY` | A randomly generated 32-byte key, encoded as 64 hexadecimal characters. |
| `PRECHECK_LOGIN_VERIFIER` | The hexadecimal HMAC-SHA256 of `precheck:password:` followed by the exact shared password. Decode the signing key from hex before computing the HMAC. |

Keep both values in the hosting environment. The Express handler serves the app and its files after password verification. The login page, its stylesheet, and the unlock form are public.

Run `npm ci` and `npm start` with both environment variables set to test locally. Use a test password and a separate signing key.
