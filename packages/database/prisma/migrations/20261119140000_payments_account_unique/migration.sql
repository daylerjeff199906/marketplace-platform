-- Una cuenta del proveedor solo puede estar conectada a UN comercio a la vez:
-- evita que el cobro de un comercio se acredite a otro y hace inequívoca la búsqueda por cuenta en los webhooks.
CREATE UNIQUE INDEX "ProviderConnection_connected_account_key"
  ON "ProviderConnection" ("provider", "externalAccountId")
  WHERE "status" = 'CONNECTED';
