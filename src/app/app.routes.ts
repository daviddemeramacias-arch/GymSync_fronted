import { Routes } from '@angular/router';
import { Login } from './pages/login/login';
import { Dashboard } from './pages/dashboard/dashboard';
import { Socios } from './pages/socios/socios';
import { NuevoPlan } from './pages/planes/nuevo-plan';
import { TodosSocios } from './pages/socios/todos-socios/todos-socios';
import { Acceso } from './pages/acceso/acceso';
import { Pagos } from './pages/pagos/pagos';
import { CuentasBancarias } from './pages/pagos/cuentas/cuentas';
import { NuevoProducto } from './pages/marketplace/nuevo-producto/nuevo-producto';
import { RegistrarPedido } from './pages/marketplace/registrar-pedido/registrar-pedido';
import { Catalogo } from './pages/marketplace/catalogo/catalogo';
import { NuevaRutina } from './pages/rutinas/nueva-rutina/nueva-rutina';
import { ListaRutinas } from './pages/rutinas/lista-rutinas/lista-rutinas';
import { Notificaciones } from './pages/notificaciones/notificaciones';
import { authGuard } from './core/auth.guard';

export const routes: Routes = [
  { path: '', component: Login },
  { path: 'dashboard', component: Dashboard, canActivate: [authGuard] },
  { path: 'socios/nuevo-plan', component: NuevoPlan, canActivate: [authGuard] },
  { path: 'socios/todos', component: TodosSocios, canActivate: [authGuard] },
  { path: 'socios', component: Socios, canActivate: [authGuard] },
  { path: 'acceso', component: Acceso, canActivate: [authGuard] },
  { path: 'pagos/cuentas', component: CuentasBancarias, canActivate: [authGuard] },
  { path: 'pagos', component: Pagos, canActivate: [authGuard] },
  { path: 'marketplace/nuevo-producto', component: NuevoProducto, canActivate: [authGuard] },
  { path: 'marketplace/registrar-pedido', component: RegistrarPedido, canActivate: [authGuard] },
  { path: 'marketplace/catalogo', component: Catalogo, canActivate: [authGuard] },
  { path: 'marketplace', redirectTo: 'marketplace/nuevo-producto', pathMatch: 'full' },
  { path: 'rutinas/nueva', component: NuevaRutina, canActivate: [authGuard] },
  { path: 'rutinas/lista', component: ListaRutinas, canActivate: [authGuard] },
  { path: 'rutinas', redirectTo: 'rutinas/nueva', pathMatch: 'full' },
  { path: 'notificaciones', component: Notificaciones, canActivate: [authGuard] },
  { path: '**', redirectTo: '' },
];
