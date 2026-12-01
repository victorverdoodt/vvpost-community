## System context

Acme Payments takes PIX and card charges from the sales channels and talks to the payment
provider. Every service inherits OAuth2 authentication from the corporate base.

```mermaid
C4Context
  title System context
  Person(customer, "Customer", "Buys in the app or on the website")
  System(acme, "Acme Payments", "Charges, refunds and customers")
  System_Ext(psp, "Payment provider", "PIX and card")
  System_Ext(idp, "Corporate identity", "OAuth2 client credentials")
  Rel(customer, acme, "Pays", "HTTPS")
  Rel(acme, psp, "Settles", "HTTPS")
  Rel(acme, idp, "Gets a token", "OAuth2")
```

## Containers

```mermaid
C4Container
  %% vvpost:cover connectors
  title Containers
  Person(customer, "Customer")
  System_Boundary(acme, "Acme Payments") {
    Container(gateway, "API Gateway", "HTTP", "Authenticates and routes")
    Container(payments, "Payments Service v1", "Node", "Charges and refunds")
    Container(customers, "Customers v2", "Node", "Customer records")
    ContainerDb(db, "Database", "PostgreSQL", "Charges and customers")
  }
  Rel(customer, gateway, "Calls", "HTTPS")
  Rel(gateway, payments, "Forwards")
  Rel(gateway, customers, "Forwards")
  Rel(payments, db, "Reads and writes")
  Rel(customers, db, "Reads and writes")
```

Map of the project's integrations (connectors, inheritance, endpoints and flows):

{{> map}}

## How to integrate

{{> include docs/integration-guide.md}}

## Components

{{> connector connector.payments.v1}}

{{> connector connector.customers.v2}}

## Dynamics

Checkout chains login, customer, cart and charge:

{{> diagram docs/diagramas/charge.mmd}}

{{> flows}}

## Deployment

{{> environments}}

{{> variables}}

## Architecture decisions

| # | Decision | Status | Date |
| --- | --- | --- | --- |
| 1 | OAuth2 auth inherited from the corporate base in every connector | accepted | 2026-10-01 |
| 2 | Idempotent charges by `customer_id` and amount | proposed | 2026-10-20 |
