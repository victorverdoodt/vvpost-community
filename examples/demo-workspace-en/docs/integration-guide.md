# Integration guide

To charge a customer, get a token from the corporate base (VVPost does this for you), create the
charge and check its status with the returned id.

## Create a charge

{{> endpoint connector.payments.v1/create_charge}}

## Common errors

| Code | When |
| --- | --- |
| `INVALID_AMOUNT` | The amount is zero or negative |
| `401` | The token expired or the client lacks permission |
