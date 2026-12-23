# Catalog service

Items, packagings and storage zones, then stock and stock counts. It verifies tokens on its own, without calling the identity service.

No other service reads its PostgreSQL database. The code arrives with PR-04.
