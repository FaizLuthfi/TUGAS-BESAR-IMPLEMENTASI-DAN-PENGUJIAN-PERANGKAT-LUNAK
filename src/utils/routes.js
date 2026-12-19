// src/utils/routes.js
import { ROLES } from "../models/constants";

export const homePath = (role) => (role === ROLES.EMPLOYEE ? "/pegawai" : "/menu");