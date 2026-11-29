# Plotchain

Binary MLM land-sales platform: Spring Boot backend (`backend/`), Angular frontend (`frontend/`), Postgres.

## Running locally

| Piece | Command | Port |
|---|---|---|
| DB | `docker compose up -d db` | 5434 |
| Backend | `cd backend && mvn spring-boot:run` | 8081 |
| Frontend | `cd frontend && npm start` | 4200 (proxies `/api` to 8081) |

Tests: `cd backend && mvn test`, `cd frontend && npm test`, phone-layout e2e `cd frontend && npm run test:mobile`.

## Docs

- `CLAUDE.md` — project rules (phone layout, tables, rewards).
- `DESIGN.md` — Viraj Acres design system.
- `docs/product/` — PRD, technical spec, compensation-plan ground-truth reference and calculator.
- `docs/superpowers/specs/` — feature design specs; `docs/superpowers/plans/spec-cycle-status.md` indexes the domain specs.
- `docs/design/` — screen mockups and reference material.
- `docs/ops/` — one-off production repair SQL.

## Deployment configuration

The backend (`backend/`, Spring Boot) reads all deployment-specific configuration from
environment variables. Defaults are defined in
[`backend/src/main/resources/application.yml`](backend/src/main/resources/application.yml).

### `JWT_SECRET` — required outside `dev`/`test`

```
jwt:
  secret: ${JWT_SECRET:dev-only-change-me-this-needs-to-be-at-least-32-bytes-long}
```

The committed default (`dev-only-change-me-this-needs-to-be-at-least-32-bytes-long`) is public
source — anyone who has read this repository knows it. If the application booted with that
value still in effect, anyone could mint their own JWT, set the `role` claim to `ADMIN`, and
sign it with the well-known secret to get an admin token for any associate UUID.

To prevent that, [`JwtService`](backend/src/main/java/com/plotchain/auth/JwtService.java)
checks the resolved secret against that literal default at startup. If it matches **and** the
active Spring profile is not `dev` or `test`, startup fails immediately with an
`IllegalStateException`. No active profile at all (the default when running "for real") is
treated as *not* dev — the guard fails closed.

Set a real secret before starting outside `dev`/`test`:

```bash
export JWT_SECRET=$(openssl rand -base64 48)
```

Also configurable, with defaults:

```
jwt:
  expiration-minutes: ${JWT_EXPIRATION_MINUTES:43200}
```

### `PLOTCHAIN_SECRETS_KEY` — required outside `dev`/`test`

```
plotchain:
  secrets-key: ${PLOTCHAIN_SECRETS_KEY:dev-only-change-me-this-encryption-key-needs-32-bytes-too}
```

Encrypts payment gateway credentials at rest (`payment_config.credentials_encrypted`). The
committed default is public source, same problem as `JWT_SECRET` above — anyone who has read
this repository knows it, so a deploy that boots with it still in effect would have every
stored gateway credential encrypted with a key anyone can read off GitHub.

[`SecretsEncryptionService`](backend/src/main/java/com/plotchain/payments/SecretsEncryptionService.java)
checks the resolved key against that literal default at startup, with the same fail-closed
guard as `JwtService`: if it matches **and** the active Spring profile is not `dev` or `test`,
startup fails immediately with an `IllegalStateException`.

Set a real key before starting outside `dev`/`test`:

```bash
export PLOTCHAIN_SECRETS_KEY=$(openssl rand -base64 32)
```

### Logging in: User ID, not email

Login (`POST /api/auth/login`) takes a **User ID**, not an email address. Every associate has a
unique `user_id` — associates get one auto-generated at provisioning (see
`PLOTCHAIN_ASSOCIATE_ID_PREFIX` below); admins and staff choose their own. Email is still
captured as a contact field, but it is no longer a credential and is not required for staff
accounts created from Company Settings.

### `PLOTCHAIN_ASSOCIATE_ID_PREFIX` — associate ID generation

```
plotchain:
  associate-id-prefix: ${PLOTCHAIN_ASSOCIATE_ID_PREFIX:VSA5}
```

[`AssociateIdGenerator`](backend/src/main/java/com/plotchain/associate/AssociateIdGenerator.java)
generates each new associate's login ID as this prefix plus a random 5-digit suffix
(e.g. `VSA583041`), retrying on collision. The default `VSA5` can be overridden per deployment;
a running instance should not change its prefix after associates already exist, since existing
IDs are not renumbered.

### Founding admin account (seeded by migration)

[`V18__seed_founding_admin.sql`](backend/src/main/resources/db/migration/V18__seed_founding_admin.sql)
inserts a single `ADMIN` associate row (`user_id` `admin`, password `ChangeMe123!`) into every
fresh database, in every environment — including every test run — with no environment variable
or manual bootstrap step required. `parent_id = NULL` makes this row the root of the binary tree
by construction, and `must_change_password = true` forces a password change via
`POST /api/associates/me/password` on first login, which is what makes shipping a fixed default
password acceptable.

This replaces the old `PLOTCHAIN_ADMIN_USER_ID` / `PLOTCHAIN_ADMIN_EMAIL` /
`PLOTCHAIN_ADMIN_PASSWORD` environment-variable bootstrap (`AdminBootstrapRunner`, deleted) —
there is nothing left to configure for the founding admin to exist.

### Database connection

From `application.yml`, with these exact defaults:

| Variable | Default |
|---|---|
| `DB_HOST` | `localhost` |
| `DB_PORT` | `5434` |
| `DB_NAME` | `plotchain` |
| `DB_USER` | `plotchain` |
| `DB_PASSWORD` | `plotchain` |

```
spring:
  datasource:
    url: jdbc:postgresql://${DB_HOST:localhost}:${DB_PORT:5434}/${DB_NAME:plotchain}
    username: ${DB_USER:plotchain}
    password: ${DB_PASSWORD:plotchain}
```

### Account creation

There is no public signup and no self-service forgotten-password flow. Accounts are created in
two ways:

- An admin calls `POST /api/associates`
  ([`AssociateController`](backend/src/main/java/com/plotchain/associate/AssociateController.java)).
- An associate enrols a new member with an e-pin: `POST /api/associates/me/epins/{id}/join`
  (needs the e-pin unlock and the associate's transaction password).

In [`SecurityConfig`](backend/src/main/java/com/plotchain/auth/SecurityConfig.java), every write
route is admin-only by default. The exceptions are `POST /api/auth/login` (no login needed) and
the self-service routes under `/api/associates/me/**`: password, profile, photo, KYC, support
tickets, e-pins and transaction password. Each of these only acts on the caller's own account,
which is read from the JWT subject. Associates change their own password with
`POST /api/associates/me/password`. A forgotten password is reset by an admin.

The response includes the generated `userId` (e.g. `VSA583041`) alongside the one-time temporary
password — the admin needs both to hand the new associate their login credentials, since the ID
is not guessable or recoverable afterwards through the API.

