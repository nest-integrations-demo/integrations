# Demo API read client

This folder is a Nest Test mode sample. It is not a live vendor integration.

The story on this branch is the one Nest shows for the Demo API:

1. Developer opens a TypeScript client for `GET /v1/items` (auth header, pagination, retries, logging).
2. Tester adds the failing case `items-empty`.
3. Developer keeps an empty list instead of dropping it.
4. QA approves the read-only contract.
5. DevOps adds the CI check so the sample pull request can merge.

The host in the sample is `https://api.demo.nest`. Calls stay read only.
