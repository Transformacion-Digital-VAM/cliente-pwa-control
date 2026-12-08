import { Component, OnInit, Inject, PLATFORM_ID, ChangeDetectorRef } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import Swal from 'sweetalert2';
import { forkJoin } from 'rxjs';
import { MagicoService } from '../../../../core/services/magico.service';
import { GrupoService } from '../../../../core/services/grupo.service';

@Component({
  selector: 'app-magico-lista',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './magico-lista.html',
  styleUrl: './magico-lista.css'
})
export class MagicoLista implements OnInit {
  creditos: any[] = [];
  asesores: any[] = [];
  coordinaciones: any[] = [];
  campanasDisponibles: string[] = [];

  // Filtros
  terminoBusqueda: string = '';
  filtroCoordinacion: string = 'todas';
  filtroAsesor: string = 'todos';
  filtroGrupo: string = 'todos';
  filtroEstado: string = 'Activo';
  filtroCampana: string = '';

  cargando: boolean = false;
  esAdmin: boolean = false;
  puedeImprimir: boolean = false;
  rolesConHoja: string[] = ['admin', 'asesor', 'master', 'coordinador', 'lector', 'superadmin'];

  /** Controla qué grupos están expandidos (por grupoId) */
  gruposExpandidos: Set<string> = new Set();

  toggleGrupo(grupoId: string): void {
    if (this.gruposExpandidos.has(grupoId)) {
      this.gruposExpandidos.delete(grupoId);
    } else {
      this.gruposExpandidos.add(grupoId);
    }
  }

  isExpanded(grupoId: string): boolean {
    return this.gruposExpandidos.has(grupoId);
  }

  constructor(
    @Inject(PLATFORM_ID) private platformId: Object,
    private magicoService: MagicoService,
    private grupoService: GrupoService,
    public router: Router,
    private cdr: ChangeDetectorRef
  ) { }

  ngOnInit(): void {
    if (isPlatformBrowser(this.platformId)) {
      const role = (localStorage.getItem('userRole') || '').toLowerCase();
      this.esAdmin = ['admin', 'superadmin', 'master', 'coordinador'].includes(role);
      this.puedeImprimir = Boolean(role) && !['asesor', 'coordinador', 'user'].includes(role);
      this.cargarDatos();
    }
  }

  cargarDatos(): void {
    this.cargando = true;
    forkJoin({
      magicos: this.magicoService.getCreditosMagicos({ estado: 'todos' }),
      asesores: this.grupoService.getAsesores(),
      coordinaciones: this.grupoService.getCoordinaciones()
    }).subscribe({
      next: ({ magicos, asesores, coordinaciones }) => {
        this.creditos = (magicos?.creditos || []).map((c: any) => {
          const totalPagado = (c.pagos || []).reduce((sum: number, p: any) => sum + (Number(p.montoPagado) || 0), 0);
          const saldoTotalBase = Number(c.saldoTotal) || ((Number(c.pagoPactado) || 0) * (Number(c.semanas) || 16));
          const saldoPendienteReal = c.estado === 'Cancelado'
            ? 0
            : Math.max(0, saldoTotalBase - totalPagado);
          return {
            ...c,
            totalPagado,
            saldoPendiente: saldoPendienteReal
          };
        });
        this.asesores = Array.isArray(asesores) ? asesores : [];
        this.coordinaciones = Array.isArray(coordinaciones) ? coordinaciones : [];

        const setCampanas = new Set<string>();
        for (const c of this.creditos) {
          if (c.campanaClave) setCampanas.add(c.campanaClave);
        }
        this.campanasDisponibles = Array.from(setCampanas).sort().reverse();

        this.cargando = false;
        this.cdr.detectChanges();
      },
      error: (err) => {
        console.error('Error al cargar listado de Mágicos:', err);
        this.cargando = false;
        this.cdr.detectChanges();
      }
    });
  }

  /** Asesores filtrados por coordinación seleccionada */
  get asesoresFiltrados(): any[] {
    if (this.filtroCoordinacion === 'todas') return this.asesores;
    return this.asesores.filter(a => {
      const coordId = typeof a.coordinacion === 'object' ? a.coordinacion?._id : a.coordinacion;
      return String(coordId) === String(this.filtroCoordinacion);
    });
  }

  /** Grupos únicos filtrados por coordinación + asesor */
  get gruposDisponibles(): any[] {
    const vistos = new Set<string>();
    const grupos: any[] = [];

    for (const c of this.creditos) {
      // Filtrar por coordinación
      if (this.filtroCoordinacion !== 'todas') {
        const coordId = typeof c.coordinacion === 'object' ? c.coordinacion?._id : c.coordinacion;
        if (String(coordId) !== String(this.filtroCoordinacion)) continue;
      }
      // Filtrar por asesor
      if (this.filtroAsesor !== 'todos') {
        const aId = typeof c.asesor === 'object' ? c.asesor?._id : c.asesor;
        if (String(aId) !== String(this.filtroAsesor)) continue;
      }

      const gId = typeof c.grupo === 'object' ? c.grupo?._id : c.grupo;
      if (gId && !vistos.has(String(gId))) {
        vistos.add(String(gId));
        grupos.push(c.grupo);
      }
    }
    return grupos.sort((a, b) => (a?.nombre || '').localeCompare(b?.nombre || ''));
  }

  /** Créditos filtrados y agrupados por grupo (el input de búsqueda filtra por cliente) */
  get creditosFiltrados(): any[] {
    const term = (this.terminoBusqueda || '').toLowerCase().trim();

    return this.creditos.filter(c => {
      // Estado
      if (this.filtroEstado !== 'todos' && c.estado !== this.filtroEstado) return false;
      // Campaña
      if (this.filtroCampana && c.campanaClave !== this.filtroCampana) return false;

      // Coordinación
      if (this.filtroCoordinacion !== 'todas') {
        const coordId = typeof c.coordinacion === 'object' ? c.coordinacion?._id : c.coordinacion;
        if (String(coordId) !== String(this.filtroCoordinacion)) return false;
      }

      // Asesor
      if (this.filtroAsesor !== 'todos') {
        const aId = typeof c.asesor === 'object' ? c.asesor?._id : c.asesor;
        if (String(aId) !== String(this.filtroAsesor)) return false;
      }

      // Grupo
      if (this.filtroGrupo !== 'todos') {
        const gId = typeof c.grupo === 'object' ? c.grupo?._id : c.grupo;
        if (String(gId) !== String(this.filtroGrupo)) return false;
      }

      // Búsqueda por texto: solo filtra por nombre de cliente
      if (term) {
        const miembroNombre = `${c.miembro?.nombre || ''} ${c.miembro?.apellidos || ''}`.toLowerCase();
        return miembroNombre.includes(term);
      }

      return true;
    });
  }

  /** Créditos agrupados por grupo para la vista principal */
  get creditosPorGrupo(): { grupoId: string; grupoNombre: string; grupoClave: string; asesor: string; creditos: any[] }[] {
    const mapa = new Map<string, { grupoId: string; grupoNombre: string; grupoClave: string; asesor: string; creditos: any[] }>();

    for (const c of this.creditosFiltrados) {
      const gId = (typeof c.grupo === 'object' ? c.grupo?._id : c.grupo) || 'sin-grupo';
      const gNombre = c.grupo?.nombre || 'Sin Grupo';
      const gClave = c.grupo?.clave || '';
      const asesorNombre = c.asesor?.nombre || c.asesor?.username || '-';

      if (!mapa.has(gId)) {
        mapa.set(gId, { grupoId: gId, grupoNombre: gNombre, grupoClave: gClave, asesor: asesorNombre, creditos: [] });
      }
      mapa.get(gId)!.creditos.push(c);
    }

    return Array.from(mapa.values()).sort((a, b) => a.grupoNombre.localeCompare(b.grupoNombre));
  }

  onCoordinacionChange(): void {
    this.filtroAsesor = 'todos';
    this.filtroGrupo = 'todos';
  }

  onAsesorChange(): void {
    this.filtroGrupo = 'todos';
  }

  get totalCreditos(): number {
    return this.creditosFiltrados.length;
  }

  get totalSolicitado(): number {
    return this.creditosFiltrados.reduce((s, c) => s + (Number(c.montoSolicitado) || 0), 0);
  }

  get totalSaldoPendiente(): number {
    return this.creditosFiltrados.reduce((s, c) => s + (Number(c.saldoPendiente) || 0), 0);
  }

  // verHojaGrupo(c: any): void {
  //   const grupoId = typeof c.grupo === 'object' ? c.grupo?._id : c.grupo;
  //   if (grupoId) {
  //     this.router.navigate(['/magicos-hoja', grupoId]);
  //   }
  // }

  async abrirHojaHtmlGrupo(grupoId: string, modo: 'preview' | 'imprimir' = 'preview', event?: Event): Promise<void> {
    if (event) event.stopPropagation();
    if (modo === 'imprimir' && !this.puedeImprimir) return;
    if (!grupoId) return;

    const grupoObj = this.creditosPorGrupo.find(g => g.grupoId === grupoId);
    const nombreGrupo = grupoObj?.grupoNombre || 'Grupo';
    const esImprimir = modo === 'imprimir';

    const { value: tipoSeleccionado, isConfirmed } = await Swal.fire({
      title: esImprimir ? 'Imprimir / Descargar Hoja Mágicos' : 'Vista Previa Hoja Mágicos',
      html: `
        <div style="text-align: left; padding-top: 8px;">
          <p style="font-size: 13px; color: #64748b; margin-bottom: 14px;">
            Grupo: <strong style="color: #1e293b;">${nombreGrupo}</strong>
          </p>
          <div>
            <label style="display: block; font-size: 11px; font-weight: 700; color: #475569; text-transform: uppercase; margin-bottom: 6px;">Tipo de Hoja</label>
            <select id="swal-tipo-hoja-magico" style="width: 100%; padding: 8px 12px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 14px; background-color: #fff;">
              <option value="llena">Hoja Llena </option>
              <option value="vacia">Hoja Vacía</option>
            </select>
          </div>
        </div>
      `,
      focusConfirm: false,
      showCancelButton: true,
      confirmButtonText: esImprimir ? 'Abrir para Imprimir / PDF' : 'Abrir Vista Previa',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#7c3aed',
      preConfirm: () => {
        const tipoElem = document.getElementById('swal-tipo-hoja-magico') as HTMLSelectElement;
        return tipoElem ? tipoElem.value : 'llena';
      }
    });

    if (isConfirmed && tipoSeleccionado) {
      const url = this.magicoService.getHojaControlMagicosUrl(grupoId, {
        incluirLiquidados: this.filtroEstado === 'todos' || this.filtroEstado === 'Liquidado',
        tipo: tipoSeleccionado,
        modo
      });
      window.open(url, '_blank');
    }
  }

  abrirHojaHtml(c: any, modo: 'preview' | 'imprimir' = 'preview', event?: Event): void {
    if (event) event.stopPropagation();
    const grupoId = typeof c.grupo === 'object' ? c.grupo?._id : c.grupo;
    if (grupoId) {
      this.abrirHojaHtmlGrupo(grupoId, modo);
    }
  }

  cancelarCredito(c: any): void {
    Swal.fire({
      title: '¿Cancelar Crédito Mágico?',
      text: `Se cancelará el crédito de ${c.miembro?.nombre || ''} ${c.miembro?.apellidos || ''}.`,
      input: 'text',
      inputPlaceholder: 'Motivo de cancelación (opcional)',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Sí, cancelar',
      cancelButtonText: 'Volver',
      confirmButtonColor: '#dc2626'
    }).then(res => {
      if (!res.isConfirmed) return;
      this.magicoService.cancelarCreditoMagico(c._id, res.value || 'Cancelación administrativa').subscribe({
        next: () => {
          Swal.fire('Cancelado', 'El crédito mágico fue cancelado.', 'success');
          this.cargarDatos();
        },
        error: (err) => {
          Swal.fire('Error', err?.error?.msg || 'No se pudo cancelar el crédito.', 'error');
        }
      });
    });
  }
}
