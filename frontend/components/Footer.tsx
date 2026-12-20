import Link from "next/link";

export function Footer() {
  return (
    <footer className="bg-brand-navy text-slate-300 mt-auto border-t border-slate-800">
      <div className="max-w-7xl mx-auto px-4 py-10 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-8 text-sm">
        <div>
          <h3 className="text-white font-bold mb-3">CloudMart Platform</h3>
          <p className="text-xs leading-relaxed text-slate-400">
            Three-tier AWS microservices storefront powered by Next.js App Router, 8 FastAPI services,
            self-managed PostgreSQL 16 (Patroni + etcd + HAProxy + PgBouncer), Redis, and RabbitMQ.
          </p>
        </div>
        <div>
          <h4 className="text-white font-semibold mb-3">Shop</h4>
          <ul className="space-y-1.5 text-xs">
            <li><Link href="/products" className="hover:text-brand-amber">All Products</Link></li>
            <li><Link href="/categories" className="hover:text-brand-amber">Browse Categories</Link></li>
            <li><Link href="/search?q=Pro" className="hover:text-brand-amber">Pro Gear</Link></li>
          </ul>
        </div>
        <div>
          <h4 className="text-white font-semibold mb-3">Customer Account</h4>
          <ul className="space-y-1.5 text-xs">
            <li><Link href="/profile" prefetch={false} className="hover:text-brand-amber">Your Profile</Link></li>
            <li><Link href="/addresses" prefetch={false} className="hover:text-brand-amber">Shipping Addresses</Link></li>
            <li><Link href="/orders" prefetch={false} className="hover:text-brand-amber">Order History &amp; Tracking</Link></li>
            <li><Link href="/cart" prefetch={false} className="hover:text-brand-amber">Shopping Cart</Link></li>
          </ul>
        </div>
        <div>
          <h4 className="text-white font-semibold mb-3">Operations</h4>
          <ul className="space-y-1.5 text-xs">
            <li><Link href="/admin" prefetch={false} className="hover:text-brand-amber">Admin Console</Link></li>
            <li><Link href="/admin/products" prefetch={false} className="hover:text-brand-amber">Catalog Management</Link></li>
            <li><Link href="/admin/inventory" prefetch={false} className="hover:text-brand-amber">Inventory Control</Link></li>
            <li><Link href="/admin/orders" prefetch={false} className="hover:text-brand-amber">Order Fulfillment</Link></li>
          </ul>
        </div>
      </div>
      <div className="border-t border-slate-800 py-4 text-center text-xs text-slate-400">
        © {new Date().getFullYear()} CloudMart Three-Tier AWS Architecture Prototype · Mock Payment Gateway Enabled
      </div>
    </footer>
  );
}
