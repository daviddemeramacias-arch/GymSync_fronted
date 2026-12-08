import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthService } from './core/auth.service';
import { Icon } from './shared/icon';

const TITLES: Record<string, string> = {
  '/dashboard': 'Dashboard',
  '/socios/nuevo-plan': 'Nuevo plan',
  '/socios/todos': 'Todos los socios',
  '/socios': 'Socios y membresias',
  '/acceso': 'Control de acceso',
  '/pagos/cuentas': 'Cuentas bancarias',
  '/pagos': 'Pagos y cobros',
  '/marketplace/nuevo-producto': 'Nuevo producto',
  '/marketplace/registrar-pedido': 'Registrar pedido',
  '/marketplace/catalogo': 'Catálogo',
  '/marketplace': 'Marketplace',
  '/rutinas/nueva': 'Nueva rutina',
  '/rutinas/lista': 'Rutinas del gimnasio',
  '/rutinas': 'Rutinas',
  '/notificaciones': 'Notificaciones',
};

const SUBTITLES: Record<string, string> = {
  '/dashboard': 'Resumen operativo de tu gimnasio',
  '/socios/nuevo-plan': 'Crea y administra los planes de membresia',
  '/socios/todos': 'Lista completa de socios del gimnasio',
  '/socios': 'Altas, planes y renovaciones',
  '/acceso': 'Ingresos y aforo en tiempo real',
  '/pagos/cuentas': 'Configura las cuentas para recibir depósitos',
  '/pagos': 'Comprobantes, aprobaciones y arqueo',
  '/marketplace/nuevo-producto': 'Agrega productos al catalogo del gimnasio',
  '/marketplace/registrar-pedido': 'Genera pedidos y gestiona compras de la PWA',
  '/marketplace/catalogo': 'Productos disponibles en el gimnasio',
  '/marketplace': 'Productos y pedidos desde la PWA',
  '/rutinas/nueva': 'Crea rutinas para tus socios',
  '/rutinas/lista': 'Listado y gestión de rutinas',
  '/rutinas': 'Programas de entrenamiento',
  '/notificaciones': 'Comunicacion con tus socios',
};

const ROLES: Record<number, string> = {
  1: 'Dueño',
  2: 'Administrador',
  3: 'Recepción',
  4: 'Socio',
};

@Component({
  imports: [CommonModule, RouterOutlet, RouterLink, RouterLinkActive, Icon],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App {
  private router = inject(Router);
  auth = inject(AuthService);

  showShell = false;
  menuOpen = false;
  pageTitle = 'Dashboard';
  pageSubtitle = SUBTITLES['/dashboard'];
  today = new Date().toLocaleDateString('es-EC', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });

  openGroups: Record<string, boolean> = {
    socios: false,
    pagos: false,
    marketplace: false,
    rutinas: false,
  };

  constructor() {
    this.router.events
      .pipe(filter((e) => e instanceof NavigationEnd), takeUntilDestroyed())
      .subscribe((e: any) => this.syncShell(e.urlAfterRedirects));
    this.syncShell(this.router.url);
  }

  private syncShell(url: string) {
    const path = (url || '/').split('?')[0];
    this.showShell = path !== '/' && path !== '';
    this.pageTitle = TITLES[path] || 'GymSync';
    this.pageSubtitle = SUBTITLES[path] || 'Panel del gimnasio';
    this.menuOpen = false;
    // keep the active group open
    if (path.startsWith('/socios')) this.openGroups['socios'] = true;
    if (path.startsWith('/pagos')) this.openGroups['pagos'] = true;
    if (path.startsWith('/marketplace')) this.openGroups['marketplace'] = true;
    if (path.startsWith('/rutinas')) this.openGroups['rutinas'] = true;
  }

  toggleGroup(group: string, event?: Event) {
    if (event) event.preventDefault();
    this.openGroups[group] = !this.openGroups[group];
  }

  isGroupOpen(group: string): boolean {
    return !!this.openGroups[group];
  }

  toggleMenu() {
    this.menuOpen = !this.menuOpen;
  }

  closeMenu() {
    this.menuOpen = false;
  }

  get userName(): string {
    const u = this.auth.user();
    if (!u) return 'Invitado';
    const name = `${u.first_name || ''} ${u.last_name || ''}`.trim();
    return name || 'Usuario';
  }

  get initials(): string {
    const u = this.auth.user();
    if (!u) return 'GS';
    return `${(u.first_name || 'G')[0]}${(u.last_name || '')[0] || ''}`.toUpperCase();
  }

  get roleLabel(): string {
    const u = this.auth.user();
    return u ? ROLES[u.role_id] || 'Staff' : 'Sin sesión';
  }

  get gymId(): string {
    const u = this.auth.user();
    return u?.gym_id ? String(u.gym_id).slice(0, 8) : '-';
  }

  logout() {
    this.auth.logout();
  }
}
