export interface AuthUser {
  id: string;
  email: string;
  role: "customer" | "admin";
  is_active: boolean;
  is_verified: boolean;
  last_login_at?: string | null;
  created_at: string;
}

export interface UserProfile {
  user_id: string;
  email: string;
  first_name: string;
  last_name: string;
  phone?: string | null;
  avatar_url?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Address {
  id: string;
  user_id: string;
  label: string;
  full_name: string;
  phone?: string | null;
  line1: string;
  line2?: string | null;
  city: string;
  state: string;
  postal_code: string;
  country: string;
  is_default: boolean;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  image_url?: string | null;
  is_active: boolean;
  product_count: number;
}

export interface ProductImage {
  id: string;
  url: string;
  alt_text?: string | null;
  sort_order: number;
  is_primary: boolean;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  slug: string;
  short_description?: string | null;
  description: string;
  category_id: string;
  category_name?: string | null;
  category_slug?: string | null;
  price_cents: number;
  compare_at_price_cents?: number | null;
  price: number;
  currency: string;
  brand?: string | null;
  rating_avg: number;
  rating_count: number;
  is_featured: boolean;
  is_active: boolean;
  attributes: Record<string, string>;
  images: ProductImage[];
  created_at: string;
  updated_at: string;
}

export interface ProductListResponse {
  items: Product[];
  total: number;
  page: number;
  page_size: number;
  pages: number;
}

export interface InventoryRecord {
  product_id: string;
  sku: string;
  quantity_on_hand: number;
  quantity_reserved: number;
  quantity_available: number;
  reorder_threshold: number;
  in_stock: boolean;
  is_low_stock: boolean;
  updated_at: string;
}

export interface CartItem {
  id: string;
  product_id: string;
  product_name: string;
  product_sku: string;
  image_url?: string | null;
  unit_price_cents: number;
  quantity: number;
  line_total_cents: number;
}

export interface Cart {
  id: string;
  user_id: string;
  currency: string;
  items: CartItem[];
  item_count: number;
  subtotal_cents: number;
  tax_cents: number;
  shipping_cents: number;
  total_cents: number;
  updated_at: string;
}

export interface OrderItem {
  id: string;
  product_id: string;
  product_sku: string;
  product_name: string;
  image_url?: string | null;
  unit_price_cents: number;
  quantity: number;
  line_total_cents: number;
}

export interface OrderStatusHistoryItem {
  id: string;
  from_status?: string | null;
  to_status: string;
  reason?: string | null;
  changed_by?: string | null;
  created_at: string;
}

export interface Order {
  id: string;
  order_number: string;
  user_id: string;
  user_email: string;
  status: string;
  currency: string;
  subtotal_cents: number;
  tax_cents: number;
  shipping_cents: number;
  total_cents: number;
  shipping_address: Record<string, string>;
  payment_id?: string | null;
  payment_status?: string | null;
  tracking_number?: string | null;
  notes?: string | null;
  items: OrderItem[];
  history: OrderStatusHistoryItem[];
  created_at: string;
  updated_at: string;
}

export function formatMoney(cents: number, currency = "USD"): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
  }).format((cents || 0) / 100);
}
