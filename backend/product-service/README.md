# Product Service (`:8003`)

Independent FastAPI microservice owning the product catalog, categories, images, filtering, and search in `product_db`. Uses Redis cache-aside with versioned invalidation and routes read queries to PostgreSQL Read Replicas (`:6433`).

## Endpoints
- `GET /api/products` (paginated, filterable, Redis-cached)
- `GET /api/products/categories` (Redis-cached)
- `GET /api/products/search`
- `GET /api/products/featured` (Redis-cached)
- `GET /api/products/{product_id}` (Redis-cached)
- `POST /api/products` (Admin only, invalidates cache)
- `PUT /api/products/{product_id}` (Admin only, invalidates cache)
- `DELETE /api/products/{product_id}` (Admin only, invalidates cache)
- `POST /api/products/categories` (Admin only)
