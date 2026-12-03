import { Component, HostBinding, HostListener, NgZone, OnDestroy, OnInit, effect, inject, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { filter, Subscription } from 'rxjs';
import { AuthService } from './auth/auth.service';
import { PhoneFormViewportService } from './core/phone-form-viewport.service';
import { IdleTimeoutService } from './auth/idle-timeout.service';
import { IdleWarningComponent } from './shared/components/idle-warning/idle-warning.component';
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
  imports: [CommonModule, RouterOutlet, TranslateModule, AdminSidebarComponent, AssociateSidebarComponent, AssociateIdentityBarComponent, IdleWarningComponent],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss'
})
export class AppComponent implements OnInit, OnDestroy {
  authService = inject(AuthService);
  private router = inject(Router);
  private idleTimeout = inject(IdleTimeoutService);
  private navigationSubscription?: Subscription;
  private phoneForm = inject(PhoneFormViewportService);
  // Re-apply the viewport when the provision panel opens/closes (no navigation happens then).
  private phoneFormEffect = effect(() => { this.phoneForm.open(); untracked(() => this.updateViewport(this.router.url)); });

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

  // A phone (touch, under 768px wide). `screen` reports the device size even under the 1200px viewport.
  private readonly isPhone = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
    && Math.min(screen.width, screen.height) < 768;
  private zone = inject(NgZone);
  private vvFrame = 0;
  private sidebarWidth = 0; // CSS px, set by updateViewport (the sidebar's own width is mid-transition then)
  // Scaled-desktop screens on a phone: publish the pinch-zoomed (visual) viewport as CSS vars so the
  // floating Log Out (.scaled-phone in _app-shell.scss) stays at the bottom-left of what is on screen.
  private onVisualViewport = () => {
    cancelAnimationFrame(this.vvFrame);
    this.vvFrame = requestAnimationFrame(() => {
      const vv = window.visualViewport!;
      const root = document.documentElement.style;
      root.setProperty('--vv-left', `${vv.offsetLeft}px`);
      root.setProperty('--vv-top', `${vv.offsetTop}px`);
      root.setProperty('--vv-height', `${vv.height}px`);
      root.setProperty('--vv-width', `${vv.width}px`);
      root.setProperty('--vv-scale', `${vv.scale}`);
      // Finger-sized (1 / zoom) but never wider than the sidebar: fully zoomed out the sidebar is only
      // ~67 device px wide, so the icon-only button shrinks to fit inside it rather than cover the data.
      const inset = Math.min(12 / vv.scale, this.sidebarWidth * 0.1);
      const button = document.querySelector<HTMLElement>('.associate-sidebar__logout');
      const fit = button?.offsetWidth ? (this.sidebarWidth - 2 * inset) / button.offsetWidth : Infinity;
      root.setProperty('--logout-inset', `${inset}px`);
      root.setProperty('--logout-scale', `${Math.min(1 / vv.scale, fit)}`);
    });
  };

  // Sidebar pin state (admin and associate), owned here (not the sidebar) because .app-content's
  // margin-left needs it too -- see app.component.html's [(pinned)] bindings. Saved in
  // localStorage so it survives reloads; pinned unless the user unpinned it.
  get sidebarPinned(): boolean {
    return localStorage.getItem(SIDEBAR_PINNED_KEY) !== 'false';
  }

  set sidebarPinned(pinned: boolean) {
    localStorage.setItem(SIDEBAR_PINNED_KEY, String(pinned));
    this.updateViewport(this.router.url); // the phone viewport width includes the sidebar's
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
    this.idleTimeout.start();
    this.isMobile = this.mobileQuery?.matches ?? false;
    this.mobileQuery?.addEventListener('change', this.onMobileChange);
    this.updateSetupRouteState(this.router.url);
    if (this.isPhone && window.visualViewport) {
      this.zone.runOutsideAngular(() => {
        window.visualViewport!.addEventListener('resize', this.onVisualViewport);
        window.visualViewport!.addEventListener('scroll', this.onVisualViewport);
      });
    }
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
    window.visualViewport?.removeEventListener('resize', this.onVisualViewport);
    window.visualViewport?.removeEventListener('scroll', this.onVisualViewport);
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

  // Dashboards, the login screens, the e-Pin Join form and an open "provision new associate" panel keep the
  // real phone layout (the two forms open full-screen there); every other screen is the desktop layout
  // scaled to fit: the viewport is 1200px plus the sidebar (rail or pinned), so the content column is always
  // 1200px wide and the phone breakpoints stay dormant. Swapped on each navigation and pin toggle.
  private updateViewport(url: string): void {
    const path = url.split(/[?#]/)[0];
    const responsive = ['/dashboard', '/admin/dashboard', '/login', '/admin/login'].includes(path)
      || path.startsWith('/e-pins/join/') || this.phoneForm.open();
    const sidebar = this.showSidebar ? parseInt(getComputedStyle(document.documentElement)
      .getPropertyValue(this.sidebarPinned ? '--sidebar-expanded-width' : '--sidebar-rail-width'), 10) || 0 : 0;
    this.sidebarWidth = sidebar;
    document.querySelector('meta[name=viewport]')?.setAttribute(
      'content', responsive ? 'width=device-width, initial-scale=1' : `width=${1200 + sidebar}`);
    document.documentElement.classList.toggle('scaled-phone', this.isPhone && !responsive);
    // The provision panel sits over a scaled-desktop page (often a wide table): clip that page so it
    // doesn't stretch the phone's layout viewport past the screen (_app-shell.scss .phone-form-open).
    document.documentElement.classList.toggle('phone-form-open', this.isPhone && this.phoneForm.open());
    if (this.isPhone && window.visualViewport) this.onVisualViewport();
  }

  private updateSetupRouteState(url: string): void {
    this.isSetupRoute = url.startsWith('/admin/setup');
    this.isChromelessRoute = this.isSetupRoute;
  }
}
