// src/services/network.js
export class ApiError extends Error {
  constructor(message, status = 500, code = "ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const randomDelay = () => 250 + Math.floor(Math.random() * 350);

export const mockRequest = (handler) =>
  new Promise((resolve, reject) => {
    setTimeout(() => {
      try {
        const data = handler();
        resolve({ status: 200, ok: true, data: JSON.parse(JSON.stringify(data ?? null)) });
      } catch (e) {
        if (e instanceof ApiError) reject(e);
        else reject(new ApiError(e.message || "Terjadi kesalahan", 500));
      }
    }, randomDelay());
  });