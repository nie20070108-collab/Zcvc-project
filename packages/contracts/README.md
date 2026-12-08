# Shared contracts (initial draft)

Public participant DTOs only. IDs are strings and timestamps are UTC ISO 8601 strings. The contracts do not implement validation or authorization; the API must do both. Question and attempt responses must be built from explicit public projections, never by serializing database records. The final API contract will be reconciled with the OpenAPI specification before implementation.
