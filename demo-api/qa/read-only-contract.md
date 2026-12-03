# Read-only contract

QA approves this Nest Test mode sample.

- The only call is `GET /v1/items`.
- The client sends `Authorization: Bearer` and `Accept: application/json`.
- An empty `items` array is a valid page and must be returned as `[]`.
- Pages follow `next` until it is absent.
- Status 429 and 5xx are retried. Other errors stop the call.
- The token stays with the caller. This sample writes nothing.
