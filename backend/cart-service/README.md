# Cart Service (`:8004`)

Independent FastAPI microservice owning per-user shopping carts in `cart_db`. Validates authoritative product pricing from `product-service` and stock availability from `inventory-service`.

## Endpoints
- `POST /api/cart/items`
- `GET /api/cart`
- `PUT /api/cart/items/{item_id}`
- `DELETE /api/cart/items/{item_id}`
- `DELETE /api/cart`
