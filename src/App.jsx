import { Routes, Route, Navigate, Outlet } from "react-router-dom";
import Navbar from "./components/Navbar";
import ProtectedRoute from "./components/ProtectedRoute";
import ToastContainer from "./components/ToastContainer";
import { useAuth } from "./hooks/useAuth";
import { ROLES } from "./models/constants";
import { homePath } from "./utils/routes";

// Halaman Publik
import LoginPage from "./pages/LoginPage";

// Halaman Bersama (customer & pegawai)
import AccountPage from "./pages/AccountPage";
import NotificationsPage from "./pages/NotificationsPage";

// Halaman Customer
import MenuCatalogPage from "./pages/customer/MenuCatalogPage";
import OrderStatusPage from "./pages/customer/OrderStatusPage";
import OrderHistoryPage from "./pages/customer/OrderHistoryPage";
import CartPage from "./pages/customer/CartPage";

// Halaman Pegawai
import EmployeeDashboardPage from "./pages/employee/EmployeeDashboardPage";
import IncomingOrdersPage from "./pages/employee/IncomingOrdersPage";
import OrderManagementPage from "./pages/employee/OrderManagementPage";
import StockManagementPage from "./pages/employee/StockManagementPage";
import AddMenuPage from "./pages/employee/AddMenuPage";
import MenuManagementPage from "./pages/employee/MenuManagementPage";
import DailyReportPage from "./pages/employee/DailyReportPage";
import EmployeeOrderHistoryPage from "./pages/employee/EmployeeOrderHistoryPage";

function AppShell() {
  return (
    <div className="min-h-screen bg-stone-50 text-stone-800 print:min-h-0 print:bg-white">
      <div className="no-print contents">
        <Navbar />
        <ToastContainer />
      </div>
      <main>
        <Outlet />
      </main>
    </div>
  );
}

function RootRedirect() {
  const { isAuthenticated, role } = useAuth();
  return <Navigate to={isAuthenticated ? homePath(role) : "/login"} replace />;
}

export default function App() {
  return (
    <Routes>
      {/* Default & Autentikasi */}
      <Route path="/" element={<RootRedirect />} />
      <Route path="/login" element={<LoginPage />} />

      {/* Halaman Customer */}
      <Route element={<ProtectedRoute role={ROLES.CUSTOMER} />}>
        <Route element={<AppShell />}>
          <Route path="/menu" element={<MenuCatalogPage />} />
          <Route path="/status" element={<OrderStatusPage />} />
          <Route path="/riwayat" element={<OrderHistoryPage />} />
          <Route path="/keranjang" element={<CartPage />} />
          <Route path="/notifikasi" element={<NotificationsPage />} />
          <Route path="/akun" element={<AccountPage />} />
          <Route path="/cart" element={<Navigate to="/keranjang" replace />} />
          <Route path="/status-pesanan" element={<Navigate to="/status" replace />} />
          <Route path="/riwayat-pesanan" element={<Navigate to="/riwayat" replace />} />
        </Route>
      </Route>

      {/* Halaman Pegawai */}
      <Route element={<ProtectedRoute role={ROLES.EMPLOYEE} />}>
        <Route element={<AppShell />}>
          <Route path="/pegawai" element={<EmployeeDashboardPage />} />
          <Route path="/pegawai/pesanan-masuk" element={<IncomingOrdersPage />} />
          <Route path="/pegawai/pesanan" element={<OrderManagementPage />} />
          <Route path="/pegawai/stok" element={<StockManagementPage />} />
          <Route path="/pegawai/menu-baru" element={<AddMenuPage key="tambah" />} />
          <Route path="/pegawai/menu/:menuId/edit" element={<AddMenuPage key="edit" />} />
          <Route path="/pegawai/menu" element={<MenuManagementPage />} />
          <Route path="/pegawai/riwayat" element={<EmployeeOrderHistoryPage />} />
          <Route path="/pegawai/laporan" element={<DailyReportPage />} />
          <Route path="/pegawai/notifikasi" element={<NotificationsPage />} />
          <Route path="/pegawai/akun" element={<AccountPage />} />
        </Route>
      </Route>

      {/* Fallback */}
      <Route path="*" element={<RootRedirect />} />
    </Routes>
  );
}
