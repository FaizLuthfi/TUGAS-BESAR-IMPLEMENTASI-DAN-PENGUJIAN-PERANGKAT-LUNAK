// src/components/BottomNav.jsx
import { NavLink } from "react-router-dom";
import {
  Bell,
  Boxes,
  ClipboardList,
  History,
  ListOrdered,
  ShoppingCart,
  User,
} from "lucide-react";
import { useAuth } from "../hooks/useAuth";
import { useCart } from "../hooks/useCart";
import { useNotifications } from "../hooks/useNotifications";

export default function BottomNav() {
  const { isEmployee } = useAuth();
  const { totalItems } = useCart();
  const { unreadCount } = useNotifications();

  const items = isEmployee
    ? [
        { to: "/pegawai/pesanan", label: "Pesanan", icon: ClipboardList },
        { to: "/pegawai/notifikasi", label: "Notifikasi", icon: Bell, badge: unreadCount },
        { to: "/pegawai/stok", label: "Stok", icon: Boxes },
        { to: "/pegawai/riwayat", label: "Riwayat", icon: History },
        { to: "/pegawai/akun", label: "Akun", icon: User },
      ]
    : [
        { to: "/status", label: "Status", icon: ListOrdered },
        { to: "/notifikasi", label: "Notifikasi", icon: Bell, badge: unreadCount },
        { to: "/keranjang", label: "Keranjang", icon: ShoppingCart, badge: totalItems },
        { to: "/riwayat", label: "Riwayat", icon: History },
        { to: "/akun", label: "Akun", icon: User },
      ];

  const activeColor = isEmployee ? "text-emerald-700" : "text-amber-700";

  return (
    <nav
      aria-label="Navigasi bawah"
      className="fixed bottom-0 left-0 right-0 z-40 border-t border-stone-200 bg-white/95 backdrop-blur lg:hidden"
    >
      <ul className="mx-auto grid max-w-lg grid-cols-5">
        {items.map(({ to, label, icon: Icon, badge }) => (
          <li key={to}>
            <NavLink
              to={to}
              className={({ isActive }) =>
                `relative flex flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-semibold transition ${
                  isActive ? activeColor : "text-stone-500 hover:text-stone-800"
                }`
              }
            >
              <span className="relative">
                <Icon className="h-5 w-5" />
                {badge > 0 && (
                  <span className="absolute -right-2 -top-1.5 flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white">
                    {badge}
                  </span>
                )}
              </span>
              <span>{label}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
