import { Component, OnInit, Inject, PLATFORM_ID, ChangeDetectorRef } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { GrupoService } from '../../../../core/services/grupo.service';
import { MagicoService } from '../../../../core/services/magico.service';
import { FormsModule } from '@angular/forms';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import Swal from 'sweetalert2';
import { AuthService } from '../../../../core/services/auth.service';
import { LocationService } from '../../../../core/services/location.service';
import { environment } from '../../../../../environments/environment';
import {
  obtenerSiglasRecibo,
  extraerSoloDigitosRecibo,
  formatearReciboConSiglas
} from '../../../../core/utils/recibo-siglas.util';

// Tipo para las pestañas
type TabTipo = 'COMUNAL_REFIL' | 'MAGICO';

@Component({
  selector: 'app-asesor-hoja-control',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './asesor-hoja-control.html',
  styleUrl: './asesor-hoja-control.css',
})


export class AsesorHojaControl implements OnInit {
  // --- PROPERTIES ---
  asesorName: string = 'Asesor';
  esCoordinador: boolean = false;
  hoyStr: string = '';
  grupoId: string | null = null;
  grupo: any = null;
  miembros: any[] = [];
  todosLosMiembros: any[] = [];
  cicloGrupo: string = '-';
  semanaActualGrupo: string = '-';
  pagos: { [miembroId: string]: any } = {};
  expandedMiembroId: string | null = null;
  accordionState: 'CC' | 'R' = 'CC';
  showAhorroModal: boolean = false;
  showPagosModal: boolean = false;
  currentTab: TabTipo = 'COMUNAL_REFIL';
  numeroRecibos: any = { COMUNAL_REFIL: '', MAGICO: '' };
  siglasRecibo: string = '';
  coordinacionesList: any[] = [];
  userCoordinacion: any = null;
  todosLosCreditos: any[] = [];
  creditosMagicosGrupo: any[] = [];
  miembrosFiltradosList: any[] = [];

  // Modal Vista Previa (Solo Lectura)
  previewUrl: string | null = null;
  previewSafeUrl: SafeResourceUrl | null = null;
  previewGrupoNombre: string = '';

  constructor(
    @Inject(PLATFORM_ID) private platformId: Object,
    private route: ActivatedRoute,
    private router: Router,
    private grupoService: GrupoService,
    private magicoService: MagicoService,
    private authService: AuthService,
    private locationService: LocationService,
    private cdr: ChangeDetectorRef,
    private sanitizer: DomSanitizer
  ) { }

  // --- LIFECYCLE HOOKS ---
  ngOnInit(): void {
    const dias = ['Domingo', 'Lunes', 'Martes', 'Miercoles', 'Jueves', 'Viernes', 'Sabado'];
    this.hoyStr = dias[new Date().getDay()];
    this.loadUserData();

    this.route.paramMap.subscribe(params => {
      this.grupoId = params.get('id');
      if (this.grupoId) {
        this.cargarDatosGrupo(this.grupoId);
      }
    });
  }

  // --- UTILS ---
  private loadUserData(): void {
    if (isPlatformBrowser(this.platformId)) {
      const userStr = localStorage.getItem('user');
      if (userStr) {
        try {
          const userObj = JSON.parse(userStr);
          this.asesorName = userObj.username || 'Asesor';
          this.userCoordinacion = userObj.coordinacion || null;
          this.siglasRecibo = obtenerSiglasRecibo(this.userCoordinacion, this.coordinacionesList);
          const role = (userObj.role || '').toString().toLowerCase().trim();
          this.esCoordinador = ['coordinador', 'admin', 'master', 'superadmin'].includes(role);
        } catch (e) {
          this.asesorName = 'Asesor';
        }
      }
    }
  }


  // filtrar tipo de credito
  // Dentro de la clase AsesorHojaControl

  toggleValidacionGrupo(): void {
    if (!this.grupo || !this.grupo._id) return;
    const nuevoEstado = !this.grupo.validada;
    this.grupoService.validarGrupo(this.grupo._id, nuevoEstado).subscribe({
      next: (res: any) => {
        this.grupo.validada = res?.validada ?? nuevoEstado;
        this.grupo.validadaPor = res?.validadaPor ?? (nuevoEstado ? this.asesorName : null);
        this.grupo.fechaValidacion = res?.fechaValidacion ?? (nuevoEstado ? new Date() : null);
        this.cdr.detectChanges();
      },
      error: (err: any) => {
        console.error('Error al validar hoja grupal:', err);
        Swal.fire('Error', 'No se pudo actualizar la validación de la hoja.', 'error');
      }
    });
  }

  // Define un mapeo para normalizar los nombres de los tabs con tus datos en MongoDB
  private readonly MAP_TABS = {
    'COMUNAL_REFIL': 'COMUNAL_REFIL',
    'MAGICO': 'MAGICO'
  };

  get miembrosFiltrados() {
    return this.miembrosParaMostrar;
  }

  private esCreditoActivoYConSaldo(c: any): boolean {
    if (!c) return false;
    if (c.estado === 'Liquidado' || c.estado === 'Cancelado') return false;
    if (c.estado && c.estado !== 'Activo') return false;
    if (c.saldoPendiente !== undefined && c.saldoPendiente !== null && Number(c.saldoPendiente) <= 0) {
      return false;
    }
    return true;
  }

  get miembrosParaMostrar(): any[] {
    if (!this.miembros || !this.todosLosCreditos) {
      return [];
    }

    const cicloSel = Number(this.cicloGrupo);

    return this.miembros
      .map(m => {
        const mIdStr = String(m._id);
        // Filtrar únicamente créditos activos y con saldo pendiente del miembro en el ciclo vigente del grupo
        const creditosMiembro = this.todosLosCreditos
          .filter((c: any) => {
            const cMId = c.miembro?._id || c.miembro;
            if (String(cMId) !== mIdStr) return false;
            if (!this.esCreditoActivoYConSaldo(c)) return false;
            if (cicloSel > 0 && Number(c.ciclo) !== cicloSel) return false;
            return true;
          })
          .sort((a: any, b: any) => {
            const diffCiclo = (Number(b.ciclo) || 0) - (Number(a.ciclo) || 0);
            if (diffCiclo !== 0) return diffCiclo;
            const timeA = new Date(a.createdAt || a.fechaPrimerPago || 0).getTime();
            const timeB = new Date(b.createdAt || b.fechaPrimerPago || 0).getTime();
            return timeB - timeA;
          });

        let credito = null;
        if (this.currentTab === 'COMUNAL_REFIL') {
          if (this.accordionState === 'CC') {
            credito = creditosMiembro.find((c: any) => c.tipoCredito === 'CC' || c.tipoCredito === '8S' || c.tipoCredito === '16S') || null;
          } else {
            credito = creditosMiembro.find((c: any) => c.tipoCredito === 'R' || c.esRefill === true || c.esRefill === 'true') || null;
          }
        } else {
          // MAGICO: priorizar créditos del módulo independiente (/api/magicos) y mantener compatibilidad con legacy
          const creditoMagicoModulo = (this.creditosMagicosGrupo || []).find((cm: any) => {
            const cmId = cm.miembro?._id || cm.miembro;
            return String(cmId) === mIdStr && this.esCreditoActivoYConSaldo(cm);
          });
          credito = creditoMagicoModulo || creditosMiembro.find((c: any) => c.tipoCredito === 'MAGICO' || c.tipoCredito === 'M') || null;
        }

        if (credito) {
          const mCopy = { ...m };
          this.asociarCreditoAMiembro(mCopy, credito, this.todosLosMiembros);
          return mCopy;
        }
        return null;
      })
      .filter(m => m !== null);
  }

  filtrarYAsociarMiembros(): void {
    if (!this.miembros || !this.todosLosCreditos) {
      this.miembrosFiltradosList = [];
      return;
    }

    this.miembrosFiltradosList = this.miembrosParaMostrar;
  }

  // --- UI CONTROLS ---
  cambiarTab(nuevaTab: TabTipo) {
    this.currentTab = nuevaTab;
    this.expandedMiembroId = null;
    if (nuevaTab === 'COMUNAL_REFIL') {
      this.accordionState = 'CC';
    }

    // Reset payments to prevent carrying over to the other tab
    this.miembros.forEach(m => {
      this.pagos[m._id] = {
        monto: 0,
        efectivoCredito: 0, transferenciaCredito: 0, depositoCredito: 0, tarjetaCredito: 0,
        ahorro: 0,
        efectivoAhorro: 0, transferenciaAhorro: 0, depositoAhorro: 0, tarjetaAhorro: 0,
        solidario: false,
        montoSolidario: 0,
        efectivoSolidario: 0, transferenciaSolidario: 0, depositoSolidario: 0, tarjetaSolidario: 0,
        beneficiariosSolidarios: [],
        fecha: new Date().toISOString().split('T')[0],
        metodoPago: '',
        metodoAhorro: '',
        metodoSolidario: '',
        selectedMetodosPago: [],
        selectedMetodosAhorro: [],
        selectedMetodosSolidario: []
      };
      this.pagos[m._id].monto = 0;
      this.pagos[m._id].recuperacionSolidario = false;
      this.pagos[m._id].montoRecuperacion = 0;
    });

    this.filtrarYAsociarMiembros();
    this.cdr.detectChanges();
  }

  togglePagoForm(miembroId: string): void {
    if (this.expandedMiembroId === miembroId) {
      this.expandedMiembroId = null;
    } else {
      this.expandedMiembroId = miembroId;
    }
  }

  abrirModalAhorro(): void {
    this.showAhorroModal = true;
  }

  cerrarModalAhorro(): void {
    this.showAhorroModal = false;
  }

  // --- GETTERS ---
  // get miembrosFiltrados(): any[] {
  //   return this.miembros.filter(m => {
  //     const tipo = m.tipoCredito?.toUpperCase();
  //     if (this.currentTab === 'COMUNAL') return tipo === 'COMUNAL' || tipo === 'CC';
  //     if (this.currentTab === 'REFIL') return tipo === 'REFIL' || tipo === 'R';
  //     if (this.currentTab === 'MAGICO') return tipo === 'MAGICO' || tipo === 'MAGICO' || tipo === 'M';
  //     return false;
  //   });
  // }

  get totalEsperado(): number {
    return this.miembrosFiltrados.reduce((sum, m) => sum + (Number(m.pagoPactado) || 0), 0);
  }

  get totalCapturado(): number {
    return this.miembrosFiltrados.reduce((sum, m) => {
      const p = this.pagos[m._id];
      // Todo el dinero físico recibido: normal + apoyo + recuperacion
      const recuperacion = (p?.recuperacionSolidario) ? (Number(p?.montoRecuperacion) || 0) : 0;
      return sum + (Number(p?.monto) || 0) + (Number(p?.montoSolidario) || 0) + recuperacion;
    }, 0);
  }

  get totalAhorrosRegistrados(): number {
    return this.miembrosFiltrados.reduce((sum, m) => {
      const p = this.pagos[m._id];
      return sum + (Number(p?.ahorro) || 0);
    }, 0);
  }

  get totalSolidarioRegistrados(): number {
    return this.miembrosFiltrados.reduce((sum, m) => {
      const p = this.pagos[m._id];
      return sum + (Number(p?.montoSolidario) || 0);
    }, 0);
  }

  get totalExcedente(): number {
    return this.miembrosFiltrados.reduce((sum, m) => {
      const p = this.pagos[m._id];
      const pactado = Number(m.pagoPactado) || 0;
      const pagadoNormal = Number(p?.monto) || 0;
      const pagadoSolidario = (p?.solidario) ? (Number(p?.montoSolidario) || 0) : 0;

      let excedente = 0;
      if (pagadoNormal > pactado) {
        excedente += (pagadoNormal - pactado);
      }

      return sum + excedente;
    }, 0);
  }

  get totalDevuelto(): number {
    return this.miembrosFiltrados.reduce((sum, m) => {
      const p = this.pagos[m._id];
      const recuperacion = (p?.recuperacionSolidario) ? (Number(p?.montoRecuperacion) || 0) : 0;
      return sum + recuperacion;
    }, 0);
  }

  get miembrosConAhorro(): any[] {
    return this.miembrosFiltrados.filter(m => (m.ahorroTotal || 0) > 0);
  }

  get totalAhorradoGrupo(): number {
    return this.miembrosConAhorro.reduce((sum, m) => sum + (m.ahorroTotal || 0), 0);
  }

  // --- DATA FETCHING ---
  cargarDatosGrupo(id: string): void {
    const forceRefresh = this.esCoordinador || (typeof navigator !== 'undefined' && navigator.onLine);
    forkJoin({
      grupos: this.grupoService.getGrupos(forceRefresh).pipe(catchError(() => of([]))),
      coordinaciones: this.grupoService.getCoordinaciones(forceRefresh).pipe(catchError(() => of([])))
    }).subscribe({
      next: ({ grupos, coordinaciones }: any) => {
        this.coordinacionesList = Array.isArray(coordinaciones) ? coordinaciones : [];
        this.grupo = (grupos || []).find((g: any) => String(g._id) === String(id));
        this.actualizarSiglasRecibo();
        this.cdr.detectChanges();
      },
      error: (err) => console.error('Error al obtener grupos:', err)
    });

    forkJoin({
      miembrosAll: this.grupoService.getMiembros(forceRefresh),
      creditosAll: this.grupoService.getCreditos({ todos: true }, forceRefresh),
      magicosGrupo: this.magicoService.getHojaGrupoMagicos(id).pipe(
        catchError(() => of({ creditos: [] }))
      )
    }).subscribe({
      next: (res: any) => {
        this.processGrupoData(id, res);
      },
      error: (err) => console.error('Error al obtener datos combinados:', err)
    });
  }

  private processGrupoData(id: string, res: any): void {
    const miembrosAll = res.miembrosAll || [];
    const creditosAll = res.creditosAll?.creditos || res.creditosAll || [];
    this.creditosMagicosGrupo = (res.magicosGrupo?.creditos || []).map((cm: any) => ({
      ...cm,
      tipoCredito: 'MAGICO',
      esCreditoMagicoModulo: true
    }));

    this.todosLosMiembros = miembrosAll;
    this.todosLosCreditos = creditosAll;

    this.cicloGrupo = '-';
    this.semanaActualGrupo = '-';

    this.miembros = miembrosAll.filter((m: any) => {
      const gId = m.grupo ? (m.grupo._id ? String(m.grupo._id) : String(m.grupo)) : null;
      return gId === String(id) || String(m.grupo) === String(id);
    });
    this.miembros.forEach(m => {
      // Asociar pagos históricos de todos los créditos del miembro para la vista de historial del grupo
      const creditosMiembro = creditosAll.filter((c: any) => {
        const mId = c.miembro ? (c.miembro._id ? String(c.miembro._id) : String(c.miembro)) : null;
        return mId === String(m._id) || String(c.miembro) === String(m._id);
      });
      const magicosMiembro = this.creditosMagicosGrupo.filter((cm: any) => {
        const mId = cm.miembro ? (cm.miembro._id ? String(cm.miembro._id) : String(cm.miembro)) : null;
        return mId === String(m._id);
      });
      const pagosHistoricos: any[] = [];
      [...creditosMiembro, ...magicosMiembro].forEach((c: any) => {
        if (c.pagos) {
          pagosHistoricos.push(...c.pagos);
        }
      });
      m.pagosHistoricos = pagosHistoricos;

      this.pagos[m._id] = {
        monto: 0,
        efectivoCredito: 0, transferenciaCredito: 0, depositoCredito: 0, tarjetaCredito: 0,
        ahorro: 0,
        efectivoAhorro: 0, transferenciaAhorro: 0, depositoAhorro: 0, tarjetaAhorro: 0,
        solidario: false,
        montoSolidario: 0,
        efectivoSolidario: 0, transferenciaSolidario: 0, depositoSolidario: 0, tarjetaSolidario: 0,
        beneficiariosSolidarios: [],
        fecha: new Date().toISOString().split('T')[0],
        metodoPago: '',
        metodoAhorro: '',
        metodoSolidario: '',
        selectedMetodosPago: [],
        selectedMetodosAhorro: [],
        selectedMetodosSolidario: [],
        aplicaGarantia: false
      };

      this.pagos[m._id].monto = 0;
      this.pagos[m._id].recuperacionSolidario = false;
      this.pagos[m._id].montoRecuperacion = 0;
    });

    // Establecer ciclo y semana actual a partir del crédito activo de mayor ciclo que encontremos del grupo
    const creditosGrupo = creditosAll
      .filter((c: any) => {
        const miembroId = c.miembro ? (c.miembro._id ? String(c.miembro._id) : String(c.miembro)) : null;
        return this.miembros.some(m => String(m._id) === String(miembroId));
      })
      .sort((a: any, b: any) => {
        const diffCiclo = (Number(b.ciclo) || 0) - (Number(a.ciclo) || 0);
        if (diffCiclo !== 0) return diffCiclo;
        if (a.estado === 'Activo' && b.estado !== 'Activo') return -1;
        if (b.estado === 'Activo' && a.estado !== 'Activo') return 1;
        return 0;
      });

    const creditoReferencia = creditosGrupo.find((c: any) => this.esCreditoActivoYConSaldo(c))
      || creditosGrupo[0];

    if (creditoReferencia) {
      if (creditoReferencia.ciclo) {
        this.cicloGrupo = creditoReferencia.ciclo.toString();
      }
      if (creditoReferencia.semanaActual) {
        this.semanaActualGrupo = creditoReferencia.semanaActual.toString();
      }
    }

    // Si en el ciclo vigente la sección por defecto (Comunal CC) no tiene créditos activos, posicionar en la pestaña activa
    const cicloActualNum = Number(this.cicloGrupo);
    const activosCiclo = creditosGrupo.filter((c: any) =>
      this.esCreditoActivoYConSaldo(c) && (cicloActualNum <= 0 || Number(c.ciclo) === cicloActualNum)
    );
    const tieneCC = activosCiclo.some((c: any) => c.tipoCredito === 'CC' || c.tipoCredito === '8S' || c.tipoCredito === '16S');
    const tieneR = activosCiclo.some((c: any) => c.tipoCredito === 'R' || c.esRefill === true || c.esRefill === 'true');
    const tieneMagico = activosCiclo.some((c: any) => c.tipoCredito === 'MAGICO' || c.tipoCredito === 'M')
      || this.creditosMagicosGrupo.some((cm: any) => this.esCreditoActivoYConSaldo(cm));

    if (!tieneCC) {
      if (tieneR) {
        this.currentTab = 'COMUNAL_REFIL';
        this.accordionState = 'R';
      } else if (tieneMagico) {
        this.currentTab = 'MAGICO';
      }
    }

    this.filtrarYAsociarMiembros();
    this.cdr.detectChanges();
  }

  asociarCreditoAMiembro(m: any, credito: any, miembrosAll: any[]): void {
    if (credito) {
      m.creditoId = credito._id;
      m.creditoTotal = credito.saldoTotal || 0;
      m.creditoPendiente = credito.saldoPendiente || 0;
      m.tipoCredito = credito.tipoCredito || 'CC';
      m.semanaActual = credito.semanaActual || 1;
      m.semanas = credito.semanas || 16;
      m.ciclo = credito.ciclo;
      m.estadoCredito = credito.estado;
      m.liquidadoConGarantia = credito.liquidadoConGarantia;
      m.esCreditoMagicoModulo = !!credito.esCreditoMagicoModulo;
      m.campanaClave = credito.campanaClave || null;

      m.totalPagado = (credito.pagos || []).reduce((sum: number, p: any) => {
        if (p.recuperacionSolidario) return sum;
        let pagado = 0;
        if (p.pagoSolidario === true || p.pagoSolidario === 'true') {
          pagado = Number(p.montoSolidario) || 0;
        } else if (p.detallesSolidario && p.detallesSolidario.length > 0) {
          pagado = 0; // Dinero prestado a otros, no suma a su pagado
        } else {
          pagado = Number(p.montoPagado) || 0; // Pago normal
        }
        return sum + pagado;
      }, 0);
      m.pagoPactado = credito.pagoPactado || m.pagoPactado || 0;

      // El historial de ahorros (Garantía) se compone de dos fuentes:
      // 1. Movimientos independientes en ahorro.pagosAhorro
      const indep = (credito.ahorro?.pagosAhorro || []).map((p: any) => ({
        fecha: p.fecha,
        monto: p.monto
      }));

      // 2. Ahorros capturados durante los pagos semanales en la Hoja de Control
      const weekly = (credito.pagos || [])
        .filter((p: any) => (p.montoAhorro || 0) > 0)
        .map((p: any) => ({
          fecha: p.fechaPago,
          monto: p.montoAhorro
        }));

      // Combinamos ambas fuentes y ordenamos por fecha descendente
      const totalMovements = [...indep, ...weekly].sort((a, b) =>
        new Date(b.fecha).getTime() - new Date(a.fecha).getTime()
      );

      m.pagosAhorro = totalMovements;
      m.ahorroTotal = totalMovements.reduce((sum, p) => sum + (Number(p.monto) || 0), 0);

      m.historialSolidario = false;
      if (credito.pagos && credito.pagos.length > 0) {
        const mIdStr = m._id.toString();

        // Deudores: Pagos solidarios donde el que pagó NO es el mismo miembro
        const deudas = credito.pagos.filter((p: any) => {
          const isSolidario = p.pagoSolidario === true || p.pagoSolidario === 'true';
          if (!isSolidario) return false;
          const prestadorId = (p.quienPrestoSolidario?._id || p.quienPrestoSolidario || '').toString();
          return prestadorId !== '' && prestadorId !== mIdStr;
        });

        // Recuperaciones: Pagos marcados con la bandera recuperacionSolidario
        const recuperaciones = credito.pagos.filter((p: any) => {
          return p.recuperacionSolidario === true;
        });

        const prestadoresMap: any = {};
        deudas.forEach((p: any) => {
          const pId = (p.quienPrestoSolidario?._id || p.quienPrestoSolidario).toString();
          if (!prestadoresMap[pId]) {
            const pObj = miembrosAll.find((x: any) => x._id.toString() === pId);
            prestadoresMap[pId] = { nombre: pObj ? `${pObj.nombre} ${pObj.apellidos}` : 'Desconocido', prestado: 0, devuelto: 0 };
          }
          prestadoresMap[pId].prestado += (Number(p.montoSolidario || p.montoPagado) || 0);
        });

        let recuperacionesLibres = 0;
        recuperaciones.forEach((p: any) => {
          if (p.detallesSolidario && Array.isArray(p.detallesSolidario) && p.detallesSolidario.length > 0) {
            p.detallesSolidario.forEach((d: any) => {
              const pId = (d.miembro?._id || d.miembro).toString();
              if (prestadoresMap[pId]) {
                prestadoresMap[pId].devuelto += (Number(d.monto) || 0);
              }
            });
          } else {
            recuperacionesLibres += (Number(p.montoSolidario || p.montoPagado) || 0);
          }
        });

        for (const pId in prestadoresMap) {
          const prest = prestadoresMap[pId];
          const maxDevolvible = prest.prestado - prest.devuelto;
          if (maxDevolvible > 0 && recuperacionesLibres > 0) {
            const descontar = Math.min(maxDevolvible, recuperacionesLibres);
            prest.devuelto += descontar;
            recuperacionesLibres -= descontar;
          }
        }

        m.prestadores = Object.keys(prestadoresMap).map(id => ({
          id,
          nombre: prestadoresMap[id].nombre,
          pendiente: prestadoresMap[id].prestado - prestadoresMap[id].devuelto
        })).filter(x => x.pendiente > 0);

        const totalAdeudadoSolidario = deudas.reduce((sum: number, p: any) => sum + (Number(p.montoSolidario || p.montoPagado) || 0), 0);
        const totalDevueltoSolidario = recuperaciones.reduce((sum: number, p: any) => sum + (Number(p.montoSolidario || p.montoPagado) || 0), 0);

        m.adeudadoSolidario = totalAdeudadoSolidario;
        m.devueltoSolidario = totalDevueltoSolidario;
        m.pendienteSolidario = totalAdeudadoSolidario - totalDevueltoSolidario;

        m.historialSolidario = m.pendienteSolidario > 0;

        if (this.pagos[m._id]) {
          this.pagos[m._id].recuperacionesDetalle = m.prestadores.map((pr: any) => ({ prestadorId: pr.id, monto: null }));
        }
      }

      m.pagosHistoricos = credito.pagos || [];

      const todayStr = new Date().toISOString().split('T')[0];
      const pagosHoy = m.pagosHistoricos.filter((p: any) => p.fechaPago && p.fechaPago.startsWith(todayStr));
      const totalPagadoHoy = pagosHoy.reduce((sum: number, p: any) => {
        if (p.recuperacionSolidario) return sum;
        let pagadoParaMi = Number(p.montoPagado) || 0;
        if (p.pagoSolidario === true || p.pagoSolidario === 'true') {
          pagadoParaMi += Number(p.montoSolidario) || 0;
        }
        return sum + pagadoParaMi;
      }, 0);

      if (pagosHoy.length > 0) {
        const ultimoPago = pagosHoy[pagosHoy.length - 1];
        m.folioHoy = ultimoPago.numeroRecibo || 'Sin Folio';

        const tipo = m.tipoCredito?.toUpperCase();
        const folioDigitos = extraerSoloDigitosRecibo(ultimoPago.numeroRecibo, this.siglasRecibo);
        if ((tipo === 'CC' || tipo === 'R' || tipo === '8S' || tipo === '16S') && !this.numeroRecibos['COMUNAL_REFIL']) this.numeroRecibos['COMUNAL_REFIL'] = folioDigitos;
        if (tipo === 'MAGICO' && !this.numeroRecibos['MAGICO']) this.numeroRecibos['MAGICO'] = folioDigitos;
      } else {
        m.folioHoy = null;
      }

      const cubrioPactado = m.pagoPactado > 0 ? (totalPagadoHoy >= m.pagoPactado) : (pagosHoy.length > 0);
      m.yaPagoHoy = pagosHoy.length > 0 && cubrioPactado;

    } else {
      m.creditoTotal = 0;
      m.creditoPendiente = 0;
      m.tipoCredito = '-';
      m.totalPagado = 0;
      m.pagoPactado = m.pagoPactado || 0;
      m.ahorroTotal = 0;
      m.pagosAhorro = [];
      m.historialSolidario = false;
      m.yaPagoHoy = false;
    }
  }

  abrirModalPagos(): void {
    this.showPagosModal = true;
  }

  cerrarModalPagos(): void {
    this.showPagosModal = false;
  }

  get pagosGrupoAgrupados(): any[] {
    const todosLosPagos: any[] = [];
    this.miembros.forEach(miembro => {
      if (miembro.pagosHistoricos && miembro.pagosHistoricos.length > 0) {
        const normales: any[] = [];
        const solidariosMap: { [key: string]: any } = {};

        miembro.pagosHistoricos.forEach((pago: any) => {
          const isSolidario = pago.pagoSolidario === true || pago.pagoSolidario === 'true';
          const fechaStr = pago.fechaPago ? new Date(pago.fechaPago).toISOString().split('T')[0] : 'sin_fecha';
          const numPago = pago.numeroPago || 0;

          if (isSolidario) {
            const key = `${fechaStr}_${numPago}`;
            const montoSol = Number(pago.montoSolidario || pago.montoPagado) || 0;
            if (!solidariosMap[key]) {
              solidariosMap[key] = {
                miembroNombre: `${miembro.nombre} ${miembro.apellidos}`,
                fechaPago: pago.fechaPago,
                montoPagado: montoSol,
                montoAhorro: Number(pago.montoAhorro) || 0,
                numeroRecibo: pago.numeroRecibo,
                metodoPago: pago.metodoPago,
                pagoSolidario: true,
                numeroPago: numPago
              };
            } else {
              // Sumar monto solidario en la misma fecha y número de pago
              solidariosMap[key].montoPagado += montoSol;
              solidariosMap[key].montoAhorro += (Number(pago.montoAhorro) || 0);
              if (pago.numeroRecibo && !solidariosMap[key].numeroRecibo?.includes(pago.numeroRecibo)) {
                solidariosMap[key].numeroRecibo = `${solidariosMap[key].numeroRecibo || ''}, ${pago.numeroRecibo}`.replace(/^, /, '');
              }
              if (pago.metodoPago && solidariosMap[key].metodoPago !== pago.metodoPago) {
                solidariosMap[key].metodoPago = 'MIXTO';
              }
            }
          } else {
            normales.push({
              miembroNombre: `${miembro.nombre} ${miembro.apellidos}`,
              fechaPago: pago.fechaPago,
              montoPagado: Number(pago.montoPagado) || 0,
              montoAhorro: Number(pago.montoAhorro) || 0,
              numeroRecibo: pago.numeroRecibo,
              metodoPago: pago.metodoPago,
              pagoSolidario: false,
              numeroPago: numPago
            });
          }
        });

        todosLosPagos.push(...normales, ...Object.values(solidariosMap));
      }
    });
    return todosLosPagos.sort((a, b) => new Date(b.fechaPago).getTime() - new Date(a.fechaPago).getTime());
  }

  get totalPagosGrupo(): number {
    return this.pagosGrupoAgrupados.reduce((sum, p) => sum + (Number(p.montoPagado) || 0), 0);
  }

  get totalAhorroPagosGrupo(): number {
    return this.pagosGrupoAgrupados.reduce((sum, p) => sum + (Number(p.montoAhorro) || 0), 0);
  }

  // --- FORM HANDLERS ---
  actualizarSiglasRecibo(): void {
    const siglas =
      obtenerSiglasRecibo(this.grupo?.coordinacion, this.coordinacionesList) ||
      obtenerSiglasRecibo(this.grupo?.asesor?.coordinacion, this.coordinacionesList) ||
      obtenerSiglasRecibo(this.userCoordinacion, this.coordinacionesList);
    this.siglasRecibo = siglas;
    // Asegurar que los inputs mantengan únicamente dígitos si ya venían precargados con prefijo
    if (this.numeroRecibos['COMUNAL_REFIL']) {
      this.numeroRecibos['COMUNAL_REFIL'] = extraerSoloDigitosRecibo(this.numeroRecibos['COMUNAL_REFIL'], this.siglasRecibo);
    }
    if (this.numeroRecibos['MAGICO']) {
      this.numeroRecibos['MAGICO'] = extraerSoloDigitosRecibo(this.numeroRecibos['MAGICO'], this.siglasRecibo);
    }
  }

  onNumeroReciboChange(valor: string): void {
    this.numeroRecibos[this.currentTab] = extraerSoloDigitosRecibo(valor, this.siglasRecibo);
  }

  getFolioCompletoActual(): string {
    return formatearReciboConSiglas(this.numeroRecibos[this.currentTab], this.siglasRecibo);
  }

  onPagoChange(): void {
    this.cdr.detectChanges();
  }

  getMetodoField(metodo: string, rubro: string): string {
    const mapPago: any = { 'E': 'efectivoCredito', 'T': 'transferenciaCredito', 'D': 'depositoCredito', 'TJ': 'tarjetaCredito' };
    const mapAhorro: any = { 'E': 'efectivoAhorro', 'T': 'transferenciaAhorro', 'D': 'depositoAhorro', 'TJ': 'tarjetaAhorro' };
    const mapSolidario: any = { 'E': 'efectivoSolidario', 'T': 'transferenciaSolidario', 'D': 'depositoSolidario', 'TJ': 'tarjetaSolidario' };

    if (rubro === 'pago') return mapPago[metodo];
    if (rubro === 'ahorro') return mapAhorro[metodo];
    return mapSolidario[metodo];
  }

  getFullNameMetodo(sigla: string): string {
    const map: any = { 'E': 'EFECTIVO', 'T': 'TRANSFERENCIA', 'D': 'DEPOSITO', 'TJ': 'TARJETA' };
    return map[sigla] || 'EFECTIVO';
  }

  calcularTotalManual(miembroId: string, rubro: string) {
    const p = this.pagos[miembroId];
    if (rubro === 'pago') {
      p.monto = (Number(p.efectivoCredito) || 0) + (Number(p.transferenciaCredito) || 0) + (Number(p.depositoCredito) || 0) + (Number(p.tarjetaCredito) || 0);
    } else if (rubro === 'ahorro') {
      p.ahorro = (Number(p.efectivoAhorro) || 0) + (Number(p.transferenciaAhorro) || 0) + (Number(p.depositoAhorro) || 0) + (Number(p.tarjetaAhorro) || 0);
    } else {
      p.montoSolidario = (Number(p.efectivoSolidario) || 0) + (Number(p.transferenciaSolidario) || 0) + (Number(p.depositoSolidario) || 0) + (Number(p.tarjetaSolidario) || 0);
    }
    this.onPagoChange();
  }

  syncGlobalMonto(miembroId: string, rubro: string) {
    const p = this.pagos[miembroId];
    const key = rubro === 'pago' ? 'selectedMetodosPago' : rubro === 'ahorro' ? 'selectedMetodosAhorro' : 'selectedMetodosSolidario';
    if (p[key].length === 1) {
      const field = this.getMetodoField(p[key][0], rubro);
      if (rubro === 'pago') p[field] = p.monto;
      else if (rubro === 'ahorro') p[field] = p.ahorro;
      else if (rubro === 'solidario') p[field] = p.montoSolidario;
    }
  }

  toggleMetodo(miembroId: string, metodo: string, rubro: 'pago' | 'ahorro' | 'solidario'): void {
    const p = this.pagos[miembroId];
    if (!p) return;

    const selectedKey = rubro === 'pago' ? 'selectedMetodosPago' : rubro === 'ahorro' ? 'selectedMetodosAhorro' : 'selectedMetodosSolidario';
    const metodoKey = rubro === 'pago' ? 'metodoPago' : rubro === 'ahorro' ? 'metodoAhorro' : 'metodoSolidario';

    const selectedMetodos = p[selectedKey];
    const index = selectedMetodos.indexOf(metodo);

    if (index > -1) {
      if (selectedMetodos.length > 1) {
        selectedMetodos.splice(index, 1);
        p[this.getMetodoField(metodo, rubro)] = 0;
        this.calcularTotalManual(miembroId, rubro);
      }
    } else {
      selectedMetodos.push(metodo);
      this.syncGlobalMonto(miembroId, rubro);
    }

    p[metodoKey] = selectedMetodos.length > 1 ? 'MIXTO' : this.getFullNameMetodo(selectedMetodos[0] || 'E');
    this.onPagoChange();
  }

  isMetodoSelected(miembroId: string, metodo: string, rubro: 'pago' | 'ahorro' | 'solidario'): boolean {
    const p = this.pagos[miembroId];
    if (!p) return false;

    const selectedKey = rubro === 'pago' ? 'selectedMetodosPago' : rubro === 'ahorro' ? 'selectedMetodosAhorro' : 'selectedMetodosSolidario';
    return p[selectedKey]?.includes(metodo) || false;
  }

  // --- HTTP PAYLOAD BUILDERS ---
  private buildPagoRequest(p: any, tipo: 'normal' | 'solidario', includeAhorro: boolean, coords: any): any {
    const payload: any = {
      fechaPago: p.fecha,
      pagoSolidario: tipo === 'solidario',
      metodoPago: tipo === 'normal' ? p.metodoPago : p.metodoSolidario,
      numeroRecibo: this.getFolioCompletoActual(),
      ...(coords ? { ubicacion: coords } : {})
    };

    if (tipo === 'normal') {
      payload.montoPagado = Number(p.monto) || 0;
      payload.efectivoCredito = Number(p.efectivoCredito) || 0;
      payload.transferenciaCredito = Number(p.transferenciaCredito) || 0;
      payload.depositoCredito = Number(p.depositoCredito) || 0;
      payload.tarjetaCredito = Number(p.tarjetaCredito) || 0;
    } else {
      // Se igualan para que el backend los registre, ya que el generador del PDF lee directamente 'montoPagado'
      payload.montoPagado = Number(p.montoSolidario) || 0;
      payload.montoSolidario = Number(p.montoSolidario) || 0;

      // Sumar los métodos de pago de cada beneficiario individualmente
      payload.efectivoSolidario = p.beneficiariosSolidarios.filter((b: any) => b.metodo === 'E').reduce((sum: number, b: any) => sum + (Number(b.monto) || 0), 0);
      payload.transferenciaSolidario = p.beneficiariosSolidarios.filter((b: any) => b.metodo === 'T').reduce((sum: number, b: any) => sum + (Number(b.monto) || 0), 0);
      payload.depositoSolidario = p.beneficiariosSolidarios.filter((b: any) => b.metodo === 'D').reduce((sum: number, b: any) => sum + (Number(b.monto) || 0), 0);
      payload.tarjetaSolidario = p.beneficiariosSolidarios.filter((b: any) => b.metodo === 'TJ').reduce((sum: number, b: any) => sum + (Number(b.monto) || 0), 0);

      const usedMethods = [payload.efectivoSolidario, payload.transferenciaSolidario, payload.depositoSolidario, payload.tarjetaSolidario].filter(v => v > 0);
      const isMixto = usedMethods.length > 1;

      if (p.beneficiariosSolidarios.length > 0) {
        payload.metodoPago = isMixto ? 'MIXTO' : this.getFullNameMetodo(p.beneficiariosSolidarios[0].metodo);
      } else {
        payload.metodoPago = 'EFECTIVO';
      }

      payload.beneficiarios = p.beneficiariosSolidarios.map((b: any) => ({
        miembro: b.miembro,
        monto: Number(b.monto),
        efectivoSolidario: b.metodo === 'E' ? Number(b.monto) : 0,
        transferenciaSolidario: b.metodo === 'T' ? Number(b.monto) : 0,
        depositoSolidario: b.metodo === 'D' ? Number(b.monto) : 0,
        tarjetaSolidario: b.metodo === 'TJ' ? Number(b.monto) : 0,
      }));
    }

    if (includeAhorro && Number(p.ahorro) > 0) {
      payload.montoAhorro = Number(p.ahorro);
      payload.efectivoAhorro = Number(p.efectivoAhorro) || 0;
      payload.transferenciaAhorro = Number(p.transferenciaAhorro) || 0;
      payload.depositoAhorro = Number(p.depositoAhorro) || 0;
      payload.tarjetaAhorro = Number(p.tarjetaAhorro) || 0;
    }

    return payload;
  }

  private buildAhorroRequest(p: any, coords: any): any {
    return {
      monto: Number(p.ahorro) || 0,
      fecha: p.fecha,
      efectivo: Number(p.efectivoAhorro) || 0,
      transferencia: Number(p.transferenciaAhorro) || 0,
      deposito: Number(p.depositoAhorro) || 0,
      tarjeta: Number(p.tarjetaAhorro) || 0,
      numeroRecibo: this.getFolioCompletoActual(),
      ...(coords ? { ubicacion: coords } : {})
    };
  }

  // --- SUBMIT HANDLING ---
  guardarPagos(): void {
    const soloDigitos = extraerSoloDigitosRecibo(this.numeroRecibos[this.currentTab], this.siglasRecibo);
    this.numeroRecibos[this.currentTab] = soloDigitos;
    const numRecibo = this.getFolioCompletoActual();
    if (!soloDigitos || !numRecibo) {
      Swal.fire('Atención', 'El número de recibo es obligatorio para guardar los datos (ingresa solo los números).', 'warning');
      return;
    }

    // Verificar que no se repita el número en otra fecha o en otra pestaña
    const todayStr = new Date().toISOString().split('T')[0];
    let reciboInvalido = false;

    for (const m of this.todosLosMiembros) {
      if (m.pagosHistoricos) {
        for (const pago of m.pagosHistoricos) {
          if (String(pago.numeroRecibo || '').trim() === numRecibo) {
            const esMismoDia = pago.fechaPago && pago.fechaPago.startsWith(todayStr);
            let esMismoTipo = false;
            if (this.currentTab === 'COMUNAL_REFIL' && (m.tipoCredito === 'CC' || m.tipoCredito === '8S' || m.tipoCredito === 'R' || m.tipoCredito === '16S')) esMismoTipo = true;
            if (this.currentTab === 'MAGICO' && m.tipoCredito === 'MAGICO') esMismoTipo = true;

            if (!esMismoDia || !esMismoTipo) {
              reciboInvalido = true;
              break;
            }
          }
        }
      }
      if (reciboInvalido) break;
    }

    if (reciboInvalido) {
      Swal.fire('Atención', `El número de recibo "${numRecibo}" ya fue utilizado anteriormente o pertenece a otro grupo. Por favor, utiliza un folio diferente.`, 'warning');
      return;
    }

    const visibleIds = new Set(this.miembrosParaMostrar.map(m => String(m._id)));
    const pagosFilterIds = Object.keys(this.pagos).filter(id => visibleIds.has(String(id)));

    // Primero validamos
    let hasData = false;
    for (const miembroId of pagosFilterIds) {
      const p = this.pagos[miembroId];
      if (p.monto > 0 || p.ahorro > 0 || (p.solidario && p.montoSolidario > 0) || p.recuperacionSolidario) hasData = true;

      const m = this.miembros.find(x => x._id === miembroId);

      // Validación Solidario (Ayuda a otros)
      if (p.solidario) {
        if (!p.beneficiariosSolidarios || p.beneficiariosSolidarios.length === 0) {
          Swal.fire('Atención', `Por favor agrega al menos un beneficiario para el apoyo solidario de ${m?.nombre}`, 'warning');
          return;
        }

        for (const ben of p.beneficiariosSolidarios) {
          if (!ben.miembro || !ben.monto || ben.monto <= 0) {
            Swal.fire('Atención', `Por favor completa correctamente los beneficiarios del apoyo para ${m?.nombre}`, 'warning');
            return;
          }
        }
      }
    }

    if (!hasData) {
      Swal.fire('Aviso', 'No hay pagos ni ahorros que guardar.', 'info');
      return;
    }

    // Calcular totales para la confirmación
    let totalCredito = 0;
    let totalSolidario = 0;
    let totalRecuperacion = 0;
    let totalAhorro = 0;
    let countMiembros = 0;

    for (const miembroId of pagosFilterIds) {
      const p = this.pagos[miembroId];
      const montoNorm = Number(p.monto) || 0;
      const montoSol = (p.solidario && p.beneficiariosSolidarios && p.beneficiariosSolidarios.length > 0) ? (Number(p.montoSolidario) || 0) : 0;
      const montoRecup = (p.recuperacionSolidario) ? (Number(p.montoRecuperacion) || 0) : 0;
      const montoAh = Number(p.ahorro) || 0;

      if (montoNorm > 0 || montoSol > 0 || montoRecup > 0 || montoAh > 0) {
        countMiembros++;
      }
      totalCredito += montoNorm;
      totalSolidario += montoSol;
      totalRecuperacion += montoRecup;
      totalAhorro += montoAh;
    }

    const totalGeneral = totalCredito + totalSolidario + totalRecuperacion + totalAhorro;
    const totalStr = totalGeneral.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    const ahora = new Date();
    const fechaHoraStr = ahora.toLocaleDateString('es-MX', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    }) + ' ' + ahora.toLocaleTimeString('es-MX', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });

    const nombreGrupo = this.grupo?.nombre || 'Grupo';
    const claveGrupo = this.grupo?.clave ? ` (Clave: ${this.grupo.clave})` : '';

    Swal.fire({
      title: '¿Confirmar Registro de Pagos?',
      icon: 'question',
      html: `
        <div style="text-align: left; font-size: 13px; color: #334155; line-height: 1.6;">
          <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px; margin-top: 10px;">
            <div style="margin-bottom: 8px;">
              <span style="font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; display: block;">Grupo:</span>
              <span style="font-size: 14px; font-weight: 800; color: #1e293b; text-transform: uppercase;">${nombreGrupo}${claveGrupo}</span>
            </div>
            <div style="margin-bottom: 8px;">
              <span style="font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; display: block;">Fecha y Hora:</span>
              <span style="font-weight: 600; color: #334155;">${fechaHoraStr}</span>
            </div>
            <div style="margin-bottom: 8px;">
              <span style="font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; display: block;">No. de Recibo / Folio:</span>
              <span style="font-weight: 700; color: #2563eb;">#${numRecibo}</span>
            </div>
            <div style="margin-bottom: 8px;">
              <span style="font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; display: block;">Integrantes con abono:</span>
              <span style="font-weight: 600; color: #334155;">${countMiembros} integrante(s)</span>
            </div>
            <div style="border-top: 1px dashed #cbd5e1; padding-top: 10px; margin-top: 10px; display: flex; justify-content: space-between; align-items: baseline;">
              <span style="font-size: 13px; font-weight: 800; color: #0f172a; text-transform: uppercase;">Total a registrar:</span>
              <span style="font-size: 20px; font-weight: 900; color: #16a34a;">$ ${totalStr}</span>
            </div>
          </div>
        </div>
      `,
      showCancelButton: true,
      confirmButtonText: 'Guardar',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#16a34a',
      cancelButtonColor: '#94a3b8',
      reverseButtons: true,
      focusConfirm: true
    }).then((result) => {
      if (result.isConfirmed) {
        this.ejecutarGuardadoPagos(pagosFilterIds);
      }
    });
  }

  ejecutarGuardadoPagos(pagosFilterIds: string[]): void {
    // Mostrar loading y obtener GPS antes de construir los requests
    Swal.fire({
      title: 'Obteniendo ubicación...',
      text: 'Por favor espere',
      allowOutsideClick: false,
      didOpen: () => { Swal.showLoading(); }
    });

    this.locationService.getCoordsFresh().then(coords => {
      const peticiones: any[] = [];
      for (const miembroId of pagosFilterIds) {
        const p = this.pagos[miembroId];
        const miembroActual = this.miembrosParaMostrar.find(m => String(m._id) === String(miembroId));

        if (!miembroActual || !miembroActual.creditoId) continue;

        const tienePagoNormal = Number(p.monto) > 0;

        if (miembroActual.esCreditoMagicoModulo) {
          if (tienePagoNormal) {
            peticiones.push(
              this.magicoService.registrarPagoMagico(
                miembroActual.creditoId,
                this.buildPagoRequest(p, 'normal', false, coords)
              )
            );
          }
          continue;
        }

        const tieneSolidario = p.solidario && p.beneficiariosSolidarios && p.beneficiariosSolidarios.length > 0;
        const tieneAhorro = Number(p.ahorro) > 0;
        const esRecuperacion = p.recuperacionSolidario && Number(p.montoRecuperacion) > 0;
        if (tienePagoNormal) {
          peticiones.push(this.grupoService.registrarPago(miembroActual.creditoId, this.buildPagoRequest(p, 'normal', tieneAhorro, coords)));
        }

        if (esRecuperacion) {
          const reqRecup: any = {
            montoPagado: 0,
            montoSolidario: Number(p.montoRecuperacion) || 0,
            efectivoSolidario: Number(p.montoRecuperacion) || 0,
            fechaPago: p.fecha,
            metodoPago: 'EFECTIVO',
            numeroRecibo: this.getFolioCompletoActual(),
            recuperacionSolidario: true,
            pagoSolidario: false,
            miembro: miembroActual._id,
            ...(coords ? { ubicacion: coords } : {})
          };

          if (p.recuperacionesDetalle && p.recuperacionesDetalle.length > 0) {
            reqRecup.beneficiarios = p.recuperacionesDetalle
              .filter((d: any) => Number(d.monto) > 0)
              .map((d: any) => ({ miembro: d.prestadorId, monto: Number(d.monto) }));
          }

          peticiones.push(this.grupoService.registrarPago(miembroActual.creditoId, reqRecup));
        }

        if (tieneSolidario) {
          peticiones.push(this.grupoService.registrarPago(miembroActual.creditoId, this.buildPagoRequest(p, 'solidario', false, coords)));
        }

        if (tieneAhorro && !tienePagoNormal) {
          peticiones.push(this.grupoService.registrarAhorro(miembroActual.creditoId, this.buildAhorroRequest(p, coords)));
        }
      }

      if (peticiones.length === 0) {
        Swal.fire('Aviso', 'No hay peticiones para procesar.', 'info');
        return;
      }

      Swal.update({ title: 'Guardando...', text: 'Por favor espere' });

      forkJoin(peticiones).subscribe({
        next: (responses) => {
          this.grupoService.limpiarCache();
          const isOffline = responses.some(r => r.offline);
          const message = isOffline
            ? 'Los pagos se han guardado localmente (Sin internet) y se subirán al servidor automáticamente al recuperar la señal.'
            : 'Pagos registrados correctamente';

          Swal.fire('Éxito', message, 'success').then(() => {
            this.router.navigate(['/home-asesor']);
          });
        },
        error: (err) => {
          Swal.fire('Error', 'Hubo un error al registrar los pagos', 'error');
          console.error(err);
        }
      });
    });
  }

  // --- NAVIGATION ---
  volver(): void {
    this.router.navigate(['/home-asesor']);
  }

  logout(): void {
    this.authService.logout();
    this.router.navigate(['/login']);
  }

  irAInicio(): void {
    this.router.navigate(['/home-asesor']);
  }

  agregarBeneficiario(miembroId: string): void {
    if (!this.pagos[miembroId].beneficiariosSolidarios) {
      this.pagos[miembroId].beneficiariosSolidarios = [];
    }
    this.pagos[miembroId].beneficiariosSolidarios.push({ miembro: '', monto: null, metodo: 'E' });
  }

  eliminarBeneficiario(miembroId: string, index: number): void {
    this.pagos[miembroId].beneficiariosSolidarios.splice(index, 1);
    this.recalcularMontoSolidario(miembroId);
  }

  recalcularMontoSolidario(miembroId: string): void {
    const p = this.pagos[miembroId];
    p.montoSolidario = p.beneficiariosSolidarios.reduce((sum: number, b: any) => sum + (Number(b.monto) || 0), 0);
    this.onPagoChange();
  }

  recalcularMontoRecuperacion(miembroId: string): void {
    const p = this.pagos[miembroId];
    if (p.recuperacionesDetalle && p.recuperacionesDetalle.length > 0) {
      p.montoRecuperacion = p.recuperacionesDetalle.reduce((sum: number, b: any) => sum + (Number(b.monto) || 0), 0);
    }
    this.onPagoChange();
  }

  // --- VISTA PREVIA (SOLO LECTURA) ---

  // getSemanasGrupoActual(): number {
  //   if (!this.grupo) return 16;
  //   const semanasEncontradas: number[] = [];
  //   for (const c of this.todosLosCreditos) {
  //     const miembroId = c.miembro?._id || c.miembro;
  //     const pertenece = this.miembros.some(m => m._id === miembroId);
  //     if (pertenece) {
  //       // const sem = Number(c.semanas) || (c.tipoCredito === '8S' ? 8 : 0);
  //       // if (sem > 0) semanasEncontradas.push(sem);
  //       const sem = Number(c.semanas) || (c.tipoCredito === '8S' ? 8 : (c.tipoCredito === '16S' || c.tipoCredito === 'CC' ? 16 : 0));
  //     }
  //   }
  //   if (semanasEncontradas.length > 0) {
  //     return Math.max(...semanasEncontradas);
  //   }
  //   return Number(this.grupo.plazoSemanas) || 16;
  // }
  getSemanasGrupoActual(): number {
    if (!this.grupo) return 16;
    const semanasEncontradas: number[] = [];
    for (const c of this.todosLosCreditos) {
      const miembroId = c.miembro?._id || c.miembro;
      const pertenece = this.miembros.some(m => m._id === miembroId);
      if (pertenece) {
        const sem = Number(c.semanas) || (c.tipoCredito === '8S' ? 8 : (c.tipoCredito === '16S' || c.tipoCredito === 'CC' ? 16 : 0));
        if (sem > 0) semanasEncontradas.push(sem);
      }
    }
    if (semanasEncontradas.length > 0) {
      return Math.max(...semanasEncontradas);
    }
    return Number(this.grupo.plazoSemanas) || 16;
  }

  generarOpcionesSemanas(totalSemanas: number): { [key: string]: string } {
    const opciones: { [key: string]: string } = {};
    opciones['completa'] = `Hoja Completa (1 - ${totalSemanas})`;

    if (totalSemanas > 8) {
      const mitad = Math.ceil(totalSemanas / 2);
      opciones['1-8'] = `Parte 1: Semanas 1 a ${mitad}`;
      opciones['9-16'] = `Parte 2: Semanas ${mitad + 1} a ${totalSemanas}`;
    }
    return opciones;
  }

  obtenerRangoSemanas(opcion: string, totalSemanas: number): { inicio: number, fin: number } {
    if (opcion === 'completa') {
      return { inicio: 1, fin: totalSemanas };
    }
    const mitad = Math.ceil(totalSemanas / 2);
    if (opcion === '1-8') {
      return { inicio: 1, fin: mitad };
    }
    if (opcion === '9-16') {
      return { inicio: mitad + 1, fin: totalSemanas };
    }
    return { inicio: 1, fin: totalSemanas };
  }

  async vistaPreviaGrupo(): Promise<void> {
    if (!this.grupo || !this.grupoId) return;

    if (this.currentTab === 'MAGICO') {
      const { value: tipoSeleccionado, isConfirmed } = await Swal.fire({
        title: 'Vista Previa Mágicos (Solo Lectura)',
        html: `
          <div style="text-align: left; padding-top: 8px;">
            <p style="font-size: 13px; color: #64748b; margin-bottom: 14px;">
              Grupo: <strong style="color: #1e293b;">${this.grupo.nombre || 'Sin Nombre'}</strong> (${this.grupo.clave || 'S/C'})
            </p>
            <div>
              <label style="display: block; font-size: 11px; font-weight: 700; color: #475569; text-transform: uppercase; margin-bottom: 6px;">Tipo de Hoja</label>
              <select id="swal-tipo-hoja-magico-hc" style="width: 100%; padding: 8px 12px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 14px; background-color: #fff;">
                <option value="llena">Hoja Llena</option>
                <option value="vacia">Hoja Vacía</option>
              </select>
            </div>
            <div style="margin-top: 14px; padding: 8px 12px; background-color: #eff6ff; border: 1px solid #bfdbfe; border-radius: 8px;">
              <p style="font-size: 11px; color: #1e40af; margin: 0; font-weight: 600;">
                Esta vista es únicamente para visualizar información en campo, sin descargas.
              </p>
            </div>
          </div>
        `,
        focusConfirm: false,
        showCancelButton: true,
        confirmButtonText: 'Abrir Vista Previa',
        cancelButtonText: 'Cancelar',
        confirmButtonColor: '#2563eb',
        preConfirm: () => {
          const tipoElem = document.getElementById('swal-tipo-hoja-magico-hc') as HTMLSelectElement;
          return tipoElem ? tipoElem.value : 'llena';
        }
      });

      if (isConfirmed && tipoSeleccionado) {
        const url = this.magicoService.getHojaControlMagicosUrl(this.grupoId, {
          tipo: tipoSeleccionado,
          modo: 'preview'
        });
        const sufijo = tipoSeleccionado === 'vacia' ? 'Mágicos - Vacía' : 'Mágicos';
        this.abrirModalPreview(url, `${this.grupo.nombre || 'Grupo'} (${sufijo})`);
      }
      return;
    }

    let ciclo = Number(this.cicloGrupo);
    if (isNaN(ciclo) || ciclo <= 0) ciclo = 1;

    const totalSemanas = this.getSemanasGrupoActual();
    const opciones = this.generarOpcionesSemanas(totalSemanas);
    const optionsHtml = Object.entries(opciones)
      .map(([val, label]) => `<option value="${val}">${label}</option>`)
      .join('');

    const { value: formValues, isConfirmed } = await Swal.fire({
      title: 'Vista Previa (Solo Lectura)',
      html: `
        <div style="text-align: left; padding-top: 8px;">
          <p style="font-size: 13px; color: #64748b; margin-bottom: 14px;">
            Grupo: <strong style="color: #1e293b;">${this.grupo.nombre || 'Sin Nombre'}</strong> (${this.grupo.clave || 'S/C'})
          </p>
          <div style="margin-bottom: 16px;">
            <label style="display: block; font-size: 11px; font-weight: 700; color: #475569; text-transform: uppercase; margin-bottom: 4px;">Tipo de Hoja</label>
            <select id="swal-tipo-hoja-hc" style="width: 100%; padding: 8px 12px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 14px; background-color: #fff;">
              <option value="llena">Hoja Llena</option>
              <option value="vacia">Hoja Vacía</option>
            </select>
          </div>
          <div>
            <label style="display: block; font-size: 11px; font-weight: 700; color: #475569; text-transform: uppercase; margin-bottom: 4px;">Rango de Semanas (${totalSemanas} semanas)</label>
            <select id="swal-rango-semanas-hc" style="width: 100%; padding: 8px 12px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 14px; background-color: #fff;">
              ${optionsHtml}
            </select>
          </div>
          <div style="margin-top: 14px; padding: 8px 12px; background-color: #eff6ff; border: 1px solid #bfdbfe; border-radius: 8px;">
            <p style="font-size: 11px; color: #1e40af; margin: 0; font-weight: 600;">
              Esta vista es únicamente para visualizar información en campo, sin descargas.
            </p>
          </div>
        </div>
      `,
      focusConfirm: false,
      showCancelButton: true,
      confirmButtonText: 'Abrir Vista Previa',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#2563eb',
      preConfirm: () => {
        const tipoElem = document.getElementById('swal-tipo-hoja-hc') as HTMLSelectElement;
        const rangoElem = document.getElementById('swal-rango-semanas-hc') as HTMLSelectElement;
        return {
          tipo: tipoElem ? tipoElem.value : 'llena',
          rango: rangoElem ? rangoElem.value : 'completa'
        };
      }
    });

    if (isConfirmed && formValues) {
      let url = `${environment.apiUrl}/creditos/hoja-control/${this.grupoId}/${ciclo}?preview=true`;
      if (formValues.tipo === 'llena') {
        url += '&llena=true';
      }
      if (formValues.rango !== 'completa') {
        const { inicio, fin } = this.obtenerRangoSemanas(formValues.rango, totalSemanas);
        url += `&semanaInicio=${inicio}&semanaFin=${fin}`;
      }
      this.abrirModalPreview(url, `${this.grupo.nombre || 'Grupo'} (Ciclo ${ciclo})`);
    }
  }

  abrirModalPreview(url: string, nombre: string): void {
    this.previewGrupoNombre = nombre;
    this.previewUrl = url;
    this.previewSafeUrl = this.sanitizer.bypassSecurityTrustResourceUrl(`${url}#toolbar=0`);
    this.cdr.detectChanges();
  }

  cerrarPreview(): void {
    this.previewUrl = null;
    this.previewSafeUrl = null;
    this.previewGrupoNombre = '';
    this.cdr.detectChanges();
  }

  abrirEnNuevaPestana(): void {
    if (this.previewUrl) {
      window.open(`${this.previewUrl}#toolbar=0`, '_blank');
    }
  }
}





