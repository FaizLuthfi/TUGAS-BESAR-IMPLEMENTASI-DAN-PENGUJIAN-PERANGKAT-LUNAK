// src/models/MenuItem.js
export function createMenuItem({
  menuId,
  name,
  description,
  price,
  stock,
  materialIds = [],
  materials = [],
  category = "Makanan",
  emoji = "🍽️",
  imageUrl = "",
}) {
  const normalizedMaterials =
    materials && materials.length > 0
      ? materials.map((m) => ({
          materialId: m.materialId ?? m.id,
          quantityNeeded: Number(m.quantityNeeded ?? m.quantity ?? 1) || 1,
        }))
      : materialIds.map((id) => ({ materialId: id, quantityNeeded: 1 }));
  return {
    menuId,
    name,
    description,
    price: Number(price),
    stock: Number(stock),
    materialIds: normalizedMaterials.map((m) => m.materialId),
    materials: normalizedMaterials,
    category,
    emoji,
    imageUrl: imageUrl || "",
  };
}

export function updateStock(menu, newStock) {
  return { ...menu, stock: Number(newStock) };
}

export function getDetails(menu) {
  return `${menu.name} - ${menu.description} (Rp${menu.price})`;
}

export function isAvailable(menu) {
  return menu.stock > 0;
}
