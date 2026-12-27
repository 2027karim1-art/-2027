/**
 * Parties & Customers API Module
 * Unified API entry point for parties and customer CRM capabilities
 */

export { partiesApi, PARTY_BASE_COLUMNS } from '../api';
export { customerApi } from './enhanced/customerApi';
export * from './enhanced/customerApi/types';
