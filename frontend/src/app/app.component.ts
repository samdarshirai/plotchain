import { Component, HostBinding, HostListener, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { filter, Subscription } from 'rxjs';
import { AuthService } from './auth/auth.service';
import { ADMIN_FAMILY_ROLES } from './admin/admin.guard';
import { AdminSidebarComponent } from './shared/components/admin-sidebar/admin-sidebar.component';
import { AssociateIdentityBarComponent } from './shared/components/associate-identity-bar/associate-identity-bar.component';
import { AssociateSidebarComponent } from './shared/components/associate-sidebar/associate-sidebar.component';

export const SIDEBAR_PINNED_KEY = 'sidebarPinned';

// /setup is a guided, pre-launch-only wizard (setupModeGuard) with its own dedicated
// step-nav -- it stays chromeless (no global chrome) so cross-navigation doesn't undercut the
// focused wizard UX. Every other authenticated route renders the real global chrome.
@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, RouterOutlet, TranslateModule, AdminSidebarComponent, AssociateSidebarComponent, AssociateIdentityBarComponent],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss'
})
export class AppComponent implements OnInit, OnDestroy {
  authService = inject(AuthService);
  private router = inject(Router);
  private navigationSubscription?: Subscription;

  // Offsets the fixed sidebar/topbar below the sticky banner (see _app-shell.scss).
  @HostBinding('class.impersonation-active') get impersonating(): boolean {
    return this.authService.isImpersonating();
  }

  isSetupRoute = false;
  isChromelessRoute = false;

  // Sidebars are an off-canvas drawer under 768px (see .mobile-drawer in _app-shell.scss).
  navOpen = false;
  isMobile = false;
  private mobileQuery = typeof matchMedia === 'function' ? matchMedia('(max-width: 767px)') : null;
  private onMobileChange = (e: MediaQueryListEvent) => { this.isMobile = e.matches; };

  // Sidebar pin state (admin and associate), owned here (not the sidebar) because .app-content's
  // margin-left needs it too -- see app.component.html's [(pinned)] bindings. Saved in
  // localStorage so it survives reloads; pinned unless the user unpinned it.
  get sidebarPinned(): boolean {
    return localStorage.getItem(SIDEBAR_PINNED_KEY) !== 'false';
  }

  set sidebarPinned(pinned: boolean) {
    localStorage.setItem(SIDEBAR_PINNED_KEY, String(pinned));
  }

  get showSidebar(): boolean {
    return this.authService.isAuthenticated() && !this.isChromelessRoute;
  }

  get showAdminChrome(): boolean {
    return this.authService.isAuthenticated() && !this.isChromelessRoute && this.isAdminFamily;
  }

  get isAdminFamily(): boolean {
    const role = this.authService.getRole();
    return role !== null && ADMIN_FAMILY_ROLES.has(role);
  }

  ngOnInit(): void {
    this.isMobile = this.mobileQuery?.matches ?? false;
    this.mobileQuery?.addEventListener('change', this.onMobileChange);
    this.updateSetupRouteState(this.router.url);
    this.updateViewport(this.router.url);
    this.navigationSubscription = this.router.events
      .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd))
      .subscribe(event => {
        this.updateSetupRouteState(event.urlAfterRedirects);
        this.updateViewport(event.urlAfterRedirects);
        this.navOpen = false;
      });
  }

  ngOnDestroy(): void {
    this.mobileQuery?.removeEventListener('change', this.onMobileChange);
    this.navigationSubscription?.unsubscribe();
  }

  // Right-click / middle-click / ctrl-click on any link while impersonating: the browser's own
  // "open in new tab" starts with empty sessionStorage, so leave the session for that tab to claim.
  @HostListener('document:contextmenu', ['$event'])
  @HostListener('document:auxclick', ['$event'])
  @HostListener('document:click', ['$event'])
  onLinkGesture(e: MouseEvent): void {
    const isLink = (e.target as Element | null)?.closest?.('a[href]');
    if (isLink && (e.type !== 'click' || e.ctrlKey || e.metaKey)) {
      this.authService.stageImpersonationHandoff();
    }
  }

  onExitImpersonation(): void {
    this.authService.exitImpersonation();
    window.close();
    this.router.navigate(['/login']); // reached only if the browser refuses to close this tab
  }

  onLogout(): void {
    const realm = this.authService.currentRealm();
    this.authService.logout(realm);
    this.router.navigate([realm === 'admin' ? '/admin/login' : '/login']);
  }

  // Dashboards and the login screens keep the real phone layout; every other screen is the desktop layout
  // scaled to fit (a 1200px-wide viewport: the phone breakpoints stay dormant). Swapped on each navigation.
  private updateViewport(url: string): void {
    const path = url.split(/[?#]/)[0];
    const responsive = ['/dashboard', '/admin/dashboard', '/login', '/admin/login'].includes(path);
    document.querySelector('meta[name=viewport]')?.setAttribute(
      'content', responsive ? 'width=device-width, initial-scale=1' : 'width=1200');
  }

  private updateSetupRouteState(url: string): void {
    this.isSetupRoute = url.startsWith('/admin/setup');
    this.isChromelessRoute = this.isSetupRoute;
  }
}
