import { Injectable } from '@angular/core';
import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';

export const API_BASE = 'http://localhost:3000/api/v1';

/** Extrae el mensaje que devuelve el backend, con fallback al error HTTP. */
export function errorMessage(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    return err.error?.message || err.error?.error || err.message;
  }
  return err instanceof Error ? err.message : 'Error inesperado';
}

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly base = API_BASE;

  constructor(private http: HttpClient) {}

  // ── M2: Socios y membresías ─────────────────────────────────────
  createUser(user: any) {
    return this.http.post<any>(`${this.base}/members/users`, user);
  }
  createPlan(plan: any) {
    return this.http.post<any>(`${this.base}/members/plans`, plan);
  }
  plans(gymId?: string) {
    return this.http.get<any>(`${this.base}/members/plans`, {
      params: this.params({ gym_id: gymId }),
    });
  }
  assignMembership(mem: any) {
    return this.http.post<any>(`${this.base}/members/memberships`, mem);
  }
  socios(gymId?: string) {
    return this.http.get<any>(`${this.base}/members/socios`, {
      params: this.params({ gym_id: gymId }),
    });
  }
  nextGymId() {
    return this.http.get<any>(`${this.base}/members/gyms/next-id`);
  }
  gyms() {
    return this.http.get<any>(`${this.base}/members/gyms`);
  }
  updateUser(id: string, data: any) {
    return this.http.patch<any>(`${this.base}/members/users/${id}`, data);
  }
  deactivateUser(id: string) {
    return this.http.patch<any>(`${this.base}/members/users/${id}/deactivate`, {});
  }

  deleteUser(id: string) {
    return this.http.delete<any>(`${this.base}/members/users/${id}`);
  }
  updateMembershipPlan(id: string, plan_id: string) {
    return this.http.patch<any>(`${this.base}/members/memberships/${id}/plan`, { plan_id });
  }
  extendMembership(id: string, days: number) {
    return this.http.patch<any>(`${this.base}/members/memberships/${id}/extend`, { days });
  }
  generatePin(user_id: string) {
    return this.http.post<any>(`${this.base}/auth/generate-pin`, { user_id });
  }

  // ── M3: Pagos ───────────────────────────────────────────────────
  pendingPayments(gymId?: string) {
    return this.http.get<any>(`${this.base}/finance/payments/pending`, {
      params: this.params({ gym_id: gymId }),
    });
  }
  approvePayment(id: string) {
    return this.http.patch<any>(`${this.base}/finance/payments/${id}/approve`, {});
  }
  rejectPayment(id: string, reason: string) {
    return this.http.patch<any>(`${this.base}/finance/payments/${id}/reject`, { reason });
  }
  bankAccounts(gymId?: string) {
    return this.http.get<any>(`${this.base}/finance/bank-accounts/admin`, {
      params: this.params({ gym_id: gymId }),
    });
  }
  createBankAccount(account: any) {
    return this.http.post<any>(`${this.base}/finance/bank-accounts`, account);
  }
  updateBankAccount(id: string, account: any) {
    return this.http.patch<any>(`${this.base}/finance/bank-accounts/${id}`, account);
  }
  deleteBankAccount(id: string) {
    return this.http.delete<any>(`${this.base}/finance/bank-accounts/${id}`);
  }

  // ── M4: Marketplace ─────────────────────────────────────────────
  products(gymId?: string) {
    return this.http.get<any>(`${this.base}/marketplace/products`, {
      params: this.params({ gym_id: gymId }),
    });
  }
  createProduct(prod: any) {
    return this.http.post<any>(`${this.base}/marketplace/products`, prod);
  }
  updateProduct(id: string, prod: any) {
    return this.http.patch<any>(`${this.base}/marketplace/products/${id}`, prod);
  }
  deleteProduct(id: string) {
    return this.http.delete<any>(`${this.base}/marketplace/products/${id}`);
  }
  createOrder(order: any) {
    return this.http.post<any>(`${this.base}/marketplace/orders`, order);
  }
  orders(gymId?: string) {
    return this.http.get<any>(`${this.base}/marketplace/orders`, {
      params: this.params({ gym_id: gymId }),
    });
  }
  updateOrderStatus(id: string, status: string) {
    return this.http.patch<any>(`${this.base}/marketplace/orders/${id}/status`, { status });
  }

  // ── M5: Rutinas ─────────────────────────────────────────────────
  // El router del backend ya está montado en /routines, por lo que sus
  // rutas internas ('/routines', '/logs') cuelgan de ese prefijo.
  routines(gymId?: string) {
    return this.http.get<any>(`${this.base}/routines/routines`, {
      params: this.params({ gym_id: gymId }),
    });
  }
  createRoutine(routine: any) {
    return this.http.post<any>(`${this.base}/routines/routines`, routine);
  }
  updateRoutine(id: string, routine: any) {
    return this.http.patch<any>(`${this.base}/routines/routines/${id}`, routine);
  }
  deleteRoutine(id: string) {
    return this.http.delete<any>(`${this.base}/routines/routines/${id}`);
  }
  addRoutineLog(log: any) {
    return this.http.post<any>(`${this.base}/routines/logs`, log);
  }
  assignRoutine(routineId: string, userId: string) {
    return this.http.post<any>(`${this.base}/routines/routines/${routineId}/assign`, { user_id: userId });
  }
  routineSuggestion(userId: string) {
    return this.http.get<any>(`${this.base}/routines/suggestions`, {
      params: this.params({ user_id: userId }),
    });
  }

  // ── M6: Notificaciones ──────────────────────────────────────────
  sendNotification(form: any) {
    return this.http.post<any>(`${this.base}/notifications/send`, form);
  }
  notificationLogs(gymId?: string) {
    return this.http.get<any>(`${this.base}/notifications/logs`, {
      params: this.params({ gym_id: gymId }),
    });
  }

  // ── M4: Accesos ─────────────────────────────────────────────────
  aforo(gymId?: string) {
    return this.http.get<any>(`${this.base}/access/aforo`, {
      params: this.params({ gym_id: gymId }),
    });
  }
  validateAccess(body: {
    gym_id: string;
    method: 'QR' | 'PIN' | 'BIOMETRIC' | 'MANUAL';
    code_4digit?: string;
    user_id?: string;
  }) {
    return this.http.post<any>(`${this.base}/access/validate`, body);
  }

  // ── M9: Métricas ────────────────────────────────────────────────
  kpis(gymId?: string) {
    return this.http.get<any>(`${this.base}/metrics/kpis`, {
      params: this.params({ gym_id: gymId }),
    });
  }
  arqueo(gymId?: string, date?: string) {
    return this.http.get<any>(`${this.base}/metrics/arqueo`, {
      params: this.params({ gym_id: gymId, date }),
    });
  }

  private params(values: Record<string, string | undefined | null>): HttpParams {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(values)) {
      if (value) params = params.set(key, value);
    }
    return params;
  }
}
