import { Component, OnInit, ChangeDetectorRef, Inject, PLATFORM_ID } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { environment } from '../../../../../environments/environment';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import Swal from 'sweetalert2';
import { ClienteService } from '../../../../core/services/cliente.service';
import { GrupoService } from '../../../../core/services/grupo.service';
import { AuthService } from '../../../../core/services/auth.service';
import { LocationService } from '../../../../core/services/location.service';
import {
  obtenerSiglasRecibo,
  extraerSoloDigitosRecibo,
  formatearReciboConSiglas
} from '../../../../core/utils/recibo-siglas.util';

@Component({
  selector: 'app-asesor-hoja-control-ind',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './asesor-hoja-control-ind.html',
  styleUrl: './asesor-hoja-control-ind.css'
})
export class AsesorHojaControlInd implements OnInit {
  clienteId: string | null = null;
  cliente: any = null;
  creditoActivo: any = null;
  cargando: boolean = true;
  error: string | null = null;
  hoy: Date = new Date();

  asesorName: string = '';
  esCoordinador: boolean = false;
  hoyStr: string = '';
  siglasRecibo: string = '';
  coordinacionesList: any[] = [];
  userCoordinacion: any = null;

  // Modal de Vista Previa (Solo Lectura)
  previewUrl: string | null = null;
  previewSafeUrl: SafeResourceUrl | null = null;
  previewClienteNombre: string = '';

  constructor(
    @Inject(PLATFORM_ID) private platformId: Object,
    private route: ActivatedRoute,
    private router: Router,
    private clienteService: ClienteService,
    private grupoService: GrupoService,
    private cdr: ChangeDetectorRef,
    private authService: AuthService,
    private locationService: LocationService,
    private sanitizer: DomSanitizer
  ) { }

  ngOnInit(): void {
    const dias = ['Domingo', 'Lunes', 'Martes', 'Miercoles', 'Jueves', 'Viernes', 'Sabado'];
    this.hoyStr = dias[new Date().getDay()];

    if (isPlatformBrowser(this.platformId)) {
      const userStr = localStorage.getItem('user');
      if (userStr) {
        try {
          const userObj = JSON.parse(userStr);
          this.asesorName = userObj.nombre || userObj.username || 'Asesor';
          this.userCoordinacion = userObj.coordinacion || null;
          this.siglasRecibo = obtenerSiglasRecibo(this.userCoordinacion, this.coordinacionesList);
          const role = (userObj.role || '').toString().toLowerCase().trim();
          this.esCoordinador = ['coordinador', 'admin', 'master', 'superadmin'].includes(role);
        } catch (e) {
          this.asesorName = 'Asesor';
        }
      }
    }

    this.clienteId = this.route.snapshot.paramMap.get('id');
    if (this.clienteId) {
      this.cargarDatos();
    } else {
      this.error = 'No se proporcionó un ID de cliente válido.';
      this.cargando = false;
    }
  }

  cargarDatos(): void {
    if (!this.clienteId) return;
    this.cargando = true;

    forkJoin({
      cliente: this.clienteService.getClientePorId(this.clienteId),
      creditosData: this.clienteService.getCreditosCliente(this.clienteId),
      coordinaciones: this.grupoService.getCoordinaciones().pipe(catchError(() => of([])))
    }).subscribe({
      next: (res: any) => {
        this.coordinacionesList = Array.isArray(res.coordinaciones) ? res.coordinaciones : [];
        this.cliente = res.cliente;
        if (!this.cliente) {
          this.error = 'Cliente no encontrado.';
          this.cargando = false;
          this.cdr.detectChanges();
          return;
        }
        this.actualizarSiglasRecibo();

        const arrCreditos = res.creditosData?.creditos || res.creditosData || [];
        const todosCreditos = Array.isArray(arrCreditos) ? arrCreditos : [];
        const creditosCliente = todosCreditos.filter((cred: any) => {
          if (cred.estado === 'Cancelado') return false;
          const cId = cred.cliente ? (cred.cliente._id ? cred.cliente._id.toString() : cred.cliente.toString()) : null;
          const mId = cred.miembro ? (cred.miembro._id ? cred.miembro._id.toString() : cred.miembro.toString()) : null;
          return cId === this.clienteId || mId === this.clienteId || cred._id === this.clienteId;
        }).sort((a: any, b: any) => {
          const diffCiclo = (Number(b.ciclo) || 0) - (Number(a.ciclo) || 0);
          if (diffCiclo !== 0) return diffCiclo;
          if (a.estado === 'Activo' && b.estado !== 'Activo') return -1;
          if (b.estado === 'Activo' && a.estado !== 'Activo') return 1;
          const timeA = new Date(a.createdAt || a.fechaPrimerPago || 0).getTime();
          const timeB = new Date(b.createdAt || b.fechaPrimerPago || 0).getTime();
          return timeB - timeA;
        });

        this.creditoActivo = creditosCliente[0] || null;

        this.cargando = false;
        this.cdr.detectChanges();
      },
      error: (err) => {
        console.error('Error al cargar datos específicos del cliente, intentando fallback:', err);
        // Fallback resiliente usando getClientes
        this.clienteService.getClientes().subscribe({
          next: (clientes) => {
            this.cliente = (clientes || []).find((c: any) => c._id === this.clienteId);
            if (!this.cliente) {
              this.error = 'Cliente no encontrado.';
              this.cargando = false;
              this.cdr.detectChanges();
              return;
            }
            this.actualizarSiglasRecibo();
            this.clienteService.getCreditos().subscribe({
              next: (creditosData) => {
                const arrCreditos = creditosData?.creditos || creditosData || [];
                const creditosCliente = (Array.isArray(arrCreditos) ? arrCreditos : []).filter((cred: any) => {
                  if (cred.estado === 'Cancelado') return false;
                  const cId = cred.cliente ? (cred.cliente._id ? cred.cliente._id.toString() : cred.cliente.toString()) : null;
                  const mId = cred.miembro ? (cred.miembro._id ? cred.miembro._id.toString() : cred.miembro.toString()) : null;
                  return cId === this.clienteId || mId === this.clienteId || cred._id === this.clienteId;
                }).sort((a: any, b: any) => {
                  const diffCiclo = (Number(b.ciclo) || 0) - (Number(a.ciclo) || 0);
                  if (diffCiclo !== 0) return diffCiclo;
                  if (a.estado === 'Activo' && b.estado !== 'Activo') return -1;
                  if (b.estado === 'Activo' && a.estado !== 'Activo') return 1;
                  const timeA = new Date(a.createdAt || a.fechaPrimerPago || 0).getTime();
                  const timeB = new Date(b.createdAt || b.fechaPrimerPago || 0).getTime();
                  return timeB - timeA;
                });
                this.creditoActivo = creditosCliente[0] || null;
                this.cargando = false;
                this.cdr.detectChanges();
              },
              error: () => {
                this.error = 'No se pudieron cargar los datos del crédito.';
                this.cargando = false;
                this.cdr.detectChanges();
              }
            });
          },
          error: () => {
            this.error = 'No se pudo cargar la información del cliente.';
            this.cargando = false;
            this.cdr.detectChanges();
          }
        });
      }
    });
  }

  actualizarSiglasRecibo(): void {
    this.siglasRecibo =
      obtenerSiglasRecibo(this.cliente?.coordinacion, this.coordinacionesList) ||
      obtenerSiglasRecibo(this.cliente?.asesor?.coordinacion, this.coordinacionesList) ||
      obtenerSiglasRecibo(this.userCoordinacion, this.coordinacionesList);
  }

  /** Consolida pagos que pertenecen a la misma transacción física (mismo recibo y fecha) */
  consolidarPagos(pagos: any[] = []): any[] {
    if (!pagos || pagos.length === 0) return [];
    const grupos: any[] = [];
    const visitados = new Set<number>();

    for (let i = 0; i < pagos.length; i++) {
      if (visitados.has(i)) continue;
      const p1 = pagos[i];
      const grupo = [p1];
      visitados.add(i);

      const fecha1 = p1.fechaPago ? new Date(p1.fechaPago) : null;
      const recibo1 = p1.numeroRecibo !== undefined && p1.numeroRecibo !== null && String(p1.numeroRecibo).trim() !== ''
        ? String(p1.numeroRecibo).trim()
        : null;

      if (recibo1 && fecha1) {
        for (let j = i + 1; j < pagos.length; j++) {
          if (visitados.has(j)) continue;
          const p2 = pagos[j];
          const recibo2 = p2.numeroRecibo !== undefined && p2.numeroRecibo !== null && String(p2.numeroRecibo).trim() !== ''
            ? String(p2.numeroRecibo).trim()
            : null;
          const fecha2 = p2.fechaPago ? new Date(p2.fechaPago) : null;

          if (recibo1 === recibo2 && fecha2) {
            const difMs = Math.abs(fecha1.getTime() - fecha2.getTime());
            const mismoDia = fecha1.toDateString() === fecha2.toDateString();
            if (mismoDia || difMs < 10 * 60 * 1000) {
              grupo.push(p2);
              visitados.add(j);
            }
          }
        }
      }

      if (grupo.length === 1) {
        grupos.push({ ...p1 });
      } else {
        const semanaPrincipal = Math.min(...grupo.map(g => Number(g.numeroPago) || 1));
        const montoPagadoTotal = grupo.reduce((sum, g) => sum + (Number(g.montoPagado) || 0), 0);
        const efectivoTotal = grupo.reduce((sum, g) => sum + (Number(g.efectivoCredito) || 0), 0);
        const transferenciaTotal = grupo.reduce((sum, g) => sum + (Number(g.transferenciaCredito) || 0), 0);
        const tarjetaTotal = grupo.reduce((sum, g) => sum + (Number(g.tarjetaCredito) || 0), 0);
        const depositoTotal = grupo.reduce((sum, g) => sum + (Number(g.depositoCredito) || 0), 0);
        const ahorroTotal = grupo.reduce((sum, g) => sum + (Number(g.montoAhorro) || 0), 0);
        const solidarioTotal = grupo.reduce((sum, g) => sum + (Number(g.montoSolidario) || 0), 0);

        const metodos: string[] = [];
        if (efectivoTotal > 0) metodos.push('EFECTIVO');
        if (transferenciaTotal > 0) metodos.push('TRANSFERENCIA');
        if (depositoTotal > 0) metodos.push('DEPOSITO');
        if (tarjetaTotal > 0) metodos.push('TARJETA');
        let metodoFinal = grupo[0].metodoPago || 'EFECTIVO';
        if (metodos.length > 1) metodoFinal = 'MIXTO';
        else if (metodos.length === 1) metodoFinal = metodos[0];

        grupos.push({
          ...grupo[0],
          numeroPago: semanaPrincipal,
          montoPagado: montoPagadoTotal,
          efectivoCredito: efectivoTotal,
          transferenciaCredito: transferenciaTotal,
          tarjetaCredito: tarjetaTotal,
          depositoCredito: depositoTotal,
          montoAhorro: ahorroTotal,
          montoSolidario: solidarioTotal,
          metodoPago: metodoFinal,
          esAdelanto: grupo.every(g => g.esAdelanto),
          esAtraso: grupo.some(g => g.esAtraso && !g.esAdelanto),
          totalPagado: Math.max(...grupo.map(g => Number(g.totalPagado) || 0))
        });
      }
    }
    return grupos;
  }

  /** Garantía disponible del crédito activo (campo `garantia` del crédito) */
  get montoGarantia(): number {
    const g = this.creditoActivo?.garantia;
    if (g === null || g === undefined) return 0;
    // Compatibilidad: algunos registros antiguos pueden guardar la garantía como objeto
    if (typeof g === 'object') return Number(g.montoCalculado ?? g.monto ?? 0) || 0;
    return Number(g) || 0;
  }

  /** Historial de pagos con pagos consolidados por recibo */
  get pagosHistorial(): any[] {
    if (!this.creditoActivo || !this.creditoActivo.pagos) return [];
    return this.consolidarPagos(this.creditoActivo.pagos);
  }

  /** Pago registrado hoy (el primero encontrado), o null si no existe */
  get pagoHoy(): any | null {
    if (!this.creditoActivo || !this.creditoActivo.pagos) return null;
    const hoyStr = this.hoy.toISOString().split('T')[0];
    return this.pagosHistorial.find((pago: any) =>
      pago.fechaPago && pago.fechaPago.startsWith(hoyStr)
    ) || null;
  }

  /** Suma de todos los pagos registrados hoy */
  get montoAbonadoHoy(): number {
    if (!this.creditoActivo || !this.creditoActivo.pagos) return 0;
    const hoyStr = this.hoy.toISOString().split('T')[0];
    return this.creditoActivo.pagos
      .filter((pago: any) => pago.fechaPago && pago.fechaPago.startsWith(hoyStr))
      .reduce((sum: number, pago: any) => sum + (pago.montoPagado || 0), 0);
  }

  /** Garantía aplicada hoy para liquidar (no es dinero recibido) */
  get montoGarantiaHoy(): number {
    if (!this.creditoActivo || !this.creditoActivo.pagos) return 0;
    const hoyStr = this.hoy.toISOString().split('T')[0];
    return this.creditoActivo.pagos
      .filter((pago: any) => pago.fechaPago && pago.fechaPago.startsWith(hoyStr))
      .reduce((sum: number, pago: any) => sum + (pago.montoGarantia || 0), 0);
  }

  /** El crédito ya no tiene saldo (liquidado con dinero y/o garantía) */
  get estaLiquidado(): boolean {
    if (!this.creditoActivo) return false;
    return this.creditoActivo.estado === 'Liquidado' || (Number(this.creditoActivo.saldoPendiente) || 0) <= 0;
  }

  /** Total aplicado al crédito: dinero + garantía aplicada */
  get totalPagadoHistorico(): number {
    if (!this.creditoActivo || !this.creditoActivo.pagos) return 0;
    return this.creditoActivo.pagos.reduce((sum: number, p: any) => sum + (p.montoPagado || 0) + (p.montoGarantia || 0), 0);
  }

  /** Determina si el crédito activo es un Refill (según banderas o rango de semanas) */
  get esRefill(): boolean {
    if (!this.creditoActivo) return false;
    const c = this.creditoActivo;
    if (c.esRefill === true || c.esRefill === 'true') return true;
    if (c.tipoCredito === 'R' || c.estadoGrupo === 'R') return true;
    if (typeof c.grupoOpcional === 'string' && /refi/i.test(c.grupoOpcional)) return true;
    const totalSemanas = Number(c.semanas) || 16;
    const mitad = Math.floor(totalSemanas / 2);
    // Si la duración pactada es menor o igual a la mitad del ciclo pero la semana actual ya superó esa mitad
    if (totalSemanas <= 12 && this.semanaActual > totalSemanas) return true;
    // Si todos los pagos registrados son de la semana siguiente a la mitad en adelante (o >= 9)
    const pagos = c.pagos || [];
    if (pagos.length > 0 && pagos.every((p: any) => (p.numeroPago || 0) > 1 && (p.numeroPago || 0) >= (mitad > 0 ? mitad + 1 : 9))) return true;
    return false;
  }

  /** Semana de inicio del crédito: según la duración total para Refills, o 1 para créditos regulares */
  get semanaInicio(): number {
    if (!this.creditoActivo) return 1;
    if (!this.esRefill) return 1;

    const totalSem = Number(this.creditoActivo.semanas) || 16;
    const pagosValidos = (this.creditoActivo.pagos || [])
      .map((p: any) => Number(p.numeroPago))
      .filter((n: number) => !isNaN(n) && n > 1);

    // Si el crédito se guardó con la duración específica del refill (<= 12 semanas)
    // ej: 8 semanas de refill en ciclo de 16, o 10 semanas de refill en ciclo de 20
    if (totalSem <= 12) {
      if (pagosValidos.length > 0) {
        return Math.min(...pagosValidos);
      }
      return totalSem + 1; // 8 -> 9; 10 -> 11; 12 -> 13
    }

    // Si el crédito tiene el total de semanas del ciclo (ej: 16, 20, 24, 32...)
    const mitadCiclo = Math.floor(totalSem / 2);
    const inicioCalculado = mitadCiclo + 1; // 16 -> 9; 20 -> 11; 24 -> 13; 32 -> 17

    if (pagosValidos.length > 0) {
      const minPago = Math.min(...pagosValidos);
      // Validamos si el pago mínimo es razonablemente el inicio del refill
      if (minPago >= inicioCalculado - 1 && minPago <= inicioCalculado + 2) {
        return minPago;
      }
    }

    return inicioCalculado;
  }

  /** Semana final del crédito según su duración (ej: 16, 20, 24, 32) */
  get semanaFin(): number {
    if (!this.creditoActivo) return 16;
    const totalSem = Number(this.creditoActivo.semanas) || 16;
    if (this.esRefill) {
      if (totalSem <= 12) {
        return this.semanaInicio + totalSem - 1;
      }
      return totalSem;
    }
    return totalSem;
  }

  get semanaActual(): number {
    return Number(this.creditoActivo?.semanaActual) || 1;
  }

  get semanasIncompletas(): { numero: number; pagado: number; falta: number }[] {
    if (!this.creditoActivo || !this.creditoActivo.pagos || this.estaLiquidado) return [];
    const pactado = this.creditoActivo.pagoPactado || 0;
    const semanaActualNum = this.semanaActual;
    const semanaInicio = this.semanaInicio;
    const incompletas: { numero: number; pagado: number; falta: number }[] = [];

    let dineroDisponible = this.totalPagadoHistorico;

    // Se evalúa únicamente desde la semana de inicio del crédito (ej. sem 9 para Refill, o sem 1)
    for (let s = semanaInicio; s < semanaActualNum; s++) {
      const pagadoParaEstaSemana = Math.min(dineroDisponible, pactado);
      const faltaEstaSemana = Math.max(0, pactado - pagadoParaEstaSemana);
      dineroDisponible = Math.max(0, dineroDisponible - pagadoParaEstaSemana);

      if (faltaEstaSemana > 0) {
        incompletas.push({
          numero: s,
          pagado: pagadoParaEstaSemana,
          falta: faltaEstaSemana
        });
      }
    }
    return incompletas;
  }

  get totalDeudaAtrasada(): number {
    if (this.estaLiquidado) return 0;
    return this.semanasIncompletas.reduce((sum, item) => sum + item.falta, 0);
  }

  get abonadoSemanaActual(): number {
    if (!this.creditoActivo || !this.creditoActivo.pagos) return 0;
    const pactado = this.creditoActivo.pagoPactado || 0;
    const semanaActualNum = this.semanaActual;
    const semanaInicio = this.semanaInicio;
    // Semanas previas transcurridas que efectivamente corresponden a este crédito
    const semanasPreviasExigibles = Math.max(0, semanaActualNum - semanaInicio);
    const dineroParaAnteriores = semanasPreviasExigibles * pactado;
    const dineroParaActualYFuturo = Math.max(0, this.totalPagadoHistorico - dineroParaAnteriores);
    return Math.min(pactado, dineroParaActualYFuturo);
  }

  get faltaSemanaActual(): number {
    if (this.estaLiquidado) return 0;
    const pactado = this.creditoActivo?.pagoPactado || 0;
    // Nunca pedir más de lo que realmente se debe del crédito
    const saldo = Number(this.creditoActivo?.saldoPendiente) || 0;
    return Math.min(saldo, Math.max(0, pactado - this.abonadoSemanaActual));
  }

  get tienePagoHoy(): boolean {
    return !this.estaLiquidado && this.faltaSemanaActual === 0 && this.totalDeudaAtrasada === 0 && this.montoAbonadoHoy > 0;
  }

  get textoBotonRegistrar(): string {
    if (this.totalDeudaAtrasada > 0) {
      return 'Registrar Pago / Atraso';
    }
    if (this.montoAbonadoHoy > 0 && this.faltaSemanaActual > 0) {
      return 'Registrar Monto Faltante';
    }
    if (this.tienePagoHoy) {
      return 'Registrar Abono Adicional';
    }
    return 'Registrar Pago';
  }

  registrarPago(): void {
    if (!this.creditoActivo) {
      Swal.fire('Error', 'No hay un crédito activo para registrar el pago.', 'error');
      return;
    }

    if (this.creditoActivo.saldoPendiente <= 0) {
      Swal.fire({
        icon: 'info',
        title: 'Crédito Liquidado',
        text: 'Este cliente ya liquidó completamente su crédito.',
        confirmButtonColor: '#3085d6'
      });
      return;
    }

    const pagoPactado = this.creditoActivo.pagoPactado || 0;
    const incompletas = this.semanasIncompletas;
    const semanaActual = this.semanaActual;
    const faltaActual = this.faltaSemanaActual;
    const totalAtrasos = this.totalDeudaAtrasada;
    const totalExigible = totalAtrasos + (faltaActual > 0 ? faltaActual : pagoPactado);
    const folioAnterior = this.pagoHoy?.numeroRecibo;

    // Generar opciones de concepto de pago
    let optionsHtml = '';
    let primerMontoDefault = pagoPactado;

    if (totalAtrasos > 0) {
      primerMontoDefault = totalAtrasos;
      optionsHtml += `<option value="atraso" data-monto="${totalAtrasos}" selected>Atraso pendiente ($${totalAtrasos.toFixed(2)})</option>`;
      optionsHtml += `<option value="actual" data-monto="${faltaActual > 0 ? faltaActual : pagoPactado}">Cuota Semana ${semanaActual} ($${(faltaActual > 0 ? faltaActual : pagoPactado).toFixed(2)})</option>`;
      optionsHtml += `<option value="total" data-monto="${totalExigible}">Total exigible ($${totalExigible.toFixed(2)})</option>`;
      optionsHtml += `<option value="libre" data-monto="">Otro monto libre</option>`;
    } else if (faltaActual > 0) {
      primerMontoDefault = faltaActual;
      optionsHtml += `<option value="actual" data-monto="${faltaActual}" selected>Cuota Semana ${semanaActual} ($${faltaActual.toFixed(2)})</option>`;
      optionsHtml += `<option value="libre" data-monto="">Otro monto libre</option>`;
    } else {
      primerMontoDefault = pagoPactado;
      const semanaSiguiente = semanaActual + 1;
      optionsHtml += `<option value="adelanto" data-monto="${pagoPactado}" selected>Adelanto Semana ${semanaSiguiente} ($${pagoPactado.toFixed(2)})</option>`;
      optionsHtml += `<option value="libre" data-monto="">Otro monto libre</option>`;
    }

    // Banner informativo de atrasos o abonos previos hoy
    let bannerHtml = '';
    if (totalAtrasos > 0) {
      bannerHtml = `
        <div class="bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mb-3 text-left">
          <p class="text-xs font-bold text-amber-700 uppercase tracking-wide mb-1"> Atención: Adeudos de semanas anteriores</p>
          ${incompletas.map(i => `<p class="text-xs text-amber-600">Semana ${i.numero}: <strong>Falta $${i.falta.toFixed(2)}</strong> (Pagado: $${i.pagado.toFixed(2)} / $${pagoPactado})</p>`).join('')}
          <p class="text-xs text-slate-700 mt-1 font-semibold">Semana ${semanaActual} (Actual): <strong>$${(faltaActual > 0 ? faltaActual : pagoPactado).toFixed(2)}</strong> &nbsp;·&nbsp; Total: <strong>$${totalExigible.toFixed(2)}</strong></p>
        </div>`;
    } else if (this.montoAbonadoHoy > 0) {
      bannerHtml = `
        <div class="bg-blue-50 border border-blue-200 rounded-lg px-3 py-2 mb-3 text-left">
          <p class="text-xs font-bold text-blue-700 uppercase tracking-wide mb-1">ℹ Pago registrado hoy</p>
          ${folioAnterior ? `<p class="text-xs text-blue-600">Folio previo: <strong>#${folioAnterior}</strong></p>` : ''}
          <p class="text-xs text-blue-600">Abonado hoy: <strong>$${this.montoAbonadoHoy.toFixed(2)}</strong> &nbsp;·&nbsp; Falta sem. actual: <strong>$${faltaActual.toFixed(2)}</strong></p>
        </div>`;
    }

    Swal.fire({
      title: totalAtrasos > 0 ? 'Registrar Pago / Atraso' : (this.montoAbonadoHoy > 0 ? 'Registrar Abono' : 'Registrar Pago'),
      html: `
        <div class="space-y-3">
          ${bannerHtml}
          
          <div class="flex items-center space-x-3 bg-slate-50 p-2 rounded-lg border border-slate-100">
            <span class="text-xs font-bold text-slate-500 uppercase tracking-widest w-24 text-right">Concepto <span class="text-blue-500">*</span></span>
            <div class="relative flex-1">
              <select id="conceptoPagoSelect" class="w-full border-slate-300 focus:ring-blue-500 rounded-lg font-bold text-xs py-2 px-3">
                ${optionsHtml}
              </select>
            </div>
          </div>

          <div class="flex items-center space-x-3 bg-slate-50 p-2 rounded-lg border border-slate-100">
            <span class="text-xs font-bold text-slate-500 uppercase tracking-widest w-24 text-right">No. Recibo <span class="text-red-500">*</span></span>
            <div class="flex items-center flex-1 bg-white border border-slate-300 rounded-lg overflow-hidden focus-within:ring-2 focus-within:ring-blue-500">
              ${this.siglasRecibo
          ? `<span class="px-2.5 py-2 bg-indigo-100 text-indigo-800 font-black text-xs select-none whitespace-nowrap border-r border-indigo-200">${this.siglasRecibo}</span>`
          : `<span class="pl-3 text-slate-400 font-bold">#</span>`}
              <input type="text" inputmode="numeric" pattern="[0-9]*" id="numeroRecibo" class="w-full border-0 focus:ring-0 font-bold px-2.5 py-2 outline-none" placeholder="Ej. 222222" required>
            </div>
          </div>

          <div class="flex items-center space-x-3 bg-slate-50 p-2 rounded-lg border border-slate-100">
            <span class="text-xs font-bold text-slate-500 uppercase tracking-widest w-24 text-right">Efectivo</span>
            <div class="relative flex-1">
              <span class="absolute left-3 top-2.5 text-slate-400 font-bold">$</span>
              <input type="number" id="montoEfectivo" class="w-full border-slate-300 focus:ring-blue-500 rounded-lg font-bold pl-7 pr-3 py-2" value="${primerMontoDefault}" min="0">
            </div>
          </div>

          <div class="flex items-center space-x-3 bg-slate-50 p-2 rounded-lg border border-slate-100">
            <span class="text-xs font-bold text-slate-500 uppercase tracking-widest w-24 text-right">Transf.</span>
            <div class="relative flex-1">
              <span class="absolute left-3 top-2.5 text-slate-400 font-bold">$</span>
              <input type="number" id="montoTransferencia" class="w-full border-slate-300 focus:ring-blue-500 rounded-lg font-bold pl-7 pr-3 py-2" placeholder="0" min="0">
            </div>
          </div>

          <div class="flex items-center space-x-3 bg-slate-50 p-2 rounded-lg border border-slate-100">
            <span class="text-xs font-bold text-slate-500 uppercase tracking-widest w-24 text-right">Depósito</span>
            <div class="relative flex-1">
              <span class="absolute left-3 top-2.5 text-slate-400 font-bold">$</span>
              <input type="number" id="montoDeposito" class="w-full border-slate-300 focus:ring-blue-500 rounded-lg font-bold pl-7 pr-3 py-2" placeholder="0" min="0">
            </div>
          </div>

          <div class="flex items-center space-x-3 bg-slate-50 p-2 rounded-lg border border-slate-100">
            <span class="text-xs font-bold text-slate-500 uppercase tracking-widest w-24 text-right">Tarjeta</span>
            <div class="relative flex-1">
              <span class="absolute left-3 top-2.5 text-slate-400 font-bold">$</span>
              <input type="number" id="montoTarjeta" class="w-full border-slate-300 focus:ring-blue-500 rounded-lg font-bold pl-7 pr-3 py-2" placeholder="0" min="0">
            </div>
          </div>
          ${semanaActual >= (this.semanaFin - 1) ? `
          <div class="flex items-center space-x-3 bg-purple-50 p-2 rounded-lg border border-purple-100 mt-2">
            <label class="flex items-center cursor-pointer w-full justify-center py-1">
              <input type="checkbox" id="aplicaGarantia" class="w-4 h-4 text-purple-600 border-gray-300 rounded focus:ring-purple-500">
              <span class="ml-2 text-xs font-bold text-purple-700 uppercase tracking-widest">Aplicar Garantía para Liquidar</span>
              <span class="ml-2 text-xs font-black text-purple-900 bg-purple-100 border border-purple-200 rounded-full px-2 py-0.5">$${this.montoGarantia.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
            </label>
          </div>
          ` : ''}
        </div>
      `,
      showCancelButton: true,
      confirmButtonText: 'Confirmar Pago',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#2563eb',
      cancelButtonColor: '#94a3b8',
      didOpen: () => {
        const selectEl = document.getElementById('conceptoPagoSelect') as HTMLSelectElement;
        const inputEf = document.getElementById('montoEfectivo') as HTMLInputElement;
        const inputRecibo = document.getElementById('numeroRecibo') as HTMLInputElement;
        if (inputRecibo) {
          inputRecibo.addEventListener('input', () => {
            inputRecibo.value = inputRecibo.value.replace(/\D/g, '');
          });
        }
        if (selectEl && inputEf) {
          selectEl.addEventListener('change', () => {
            const selectedOpt = selectEl.options[selectEl.selectedIndex];
            const sugerido = selectedOpt?.getAttribute('data-monto');
            if (sugerido && Number(sugerido) > 0) {
              inputEf.value = sugerido;
            }
          });
        }
      },
      preConfirm: () => {
        const rawRecibo = (document.getElementById('numeroRecibo') as HTMLInputElement).value || '';
        const soloDigitosRecibo = extraerSoloDigitosRecibo(rawRecibo, this.siglasRecibo);
        const valRecibo = formatearReciboConSiglas(soloDigitosRecibo, this.siglasRecibo);
        const valEf = parseFloat((document.getElementById('montoEfectivo') as HTMLInputElement).value) || 0;
        const valTr = parseFloat((document.getElementById('montoTransferencia') as HTMLInputElement).value) || 0;
        const valDe = parseFloat((document.getElementById('montoDeposito') as HTMLInputElement).value) || 0;
        const valTa = parseFloat((document.getElementById('montoTarjeta') as HTMLInputElement).value) || 0;
        const chkGarantia = document.getElementById('aplicaGarantia') as HTMLInputElement;
        const aplicaGarantia = chkGarantia ? chkGarantia.checked : false;

        if (!soloDigitosRecibo || !valRecibo) {
          Swal.showValidationMessage('Ingresa un número de recibo válido (solo números)');
          return false;
        }

        const monto = valEf + valTr + valDe + valTa;
        if (monto <= 0 && !aplicaGarantia) {
          Swal.showValidationMessage('Ingresa un monto válido mayor a 0 o aplica garantía');
          return false;
        }

        const metodos = [];
        if (valEf > 0) metodos.push('EFECTIVO');
        if (valTr > 0) metodos.push('TRANSFERENCIA');
        if (valDe > 0) metodos.push('DEPOSITO');
        if (valTa > 0) metodos.push('TARJETA');

        let metodoFinal = 'EFECTIVO';
        if (metodos.length === 1) metodoFinal = metodos[0];
        else if (metodos.length > 1) metodoFinal = 'MIXTO';

        return {
          montoPagado: monto,
          metodoPago: metodoFinal,
          efectivoCredito: valEf,
          transferenciaCredito: valTr,
          depositoCredito: valDe,
          tarjetaCredito: valTa,
          numeroRecibo: valRecibo,
          numeroPago: semanaActual,
          aplicaGarantia: aplicaGarantia
        };
      }
    }).then(async (result) => {
      if (result.isConfirmed && result.value) {
        const pagoData = result.value;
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

        const nombreCliente = `${this.cliente?.nombre || ''} ${this.cliente?.apellidos || ''}`.trim() || 'Cliente Individual';
        const totalStr = Number(pagoData.montoPagado || 0).toLocaleString('es-MX', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2
        });

        const confirmResult = await Swal.fire({
          title: '¿Confirmar Registro de Pago?',
          icon: 'question',
          html: `
            <div style="text-align: left; font-size: 13px; color: #334155; line-height: 1.6;">
              <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px; margin-top: 10px;">
                <div style="margin-bottom: 8px;">
                  <span style="font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; display: block;">Cliente (Individual):</span>
                  <span style="font-size: 14px; font-weight: 800; color: #1e293b; text-transform: uppercase;">${nombreCliente}</span>
                </div>
                <div style="margin-bottom: 8px;">
                  <span style="font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; display: block;">Fecha y Hora:</span>
                  <span style="font-weight: 600; color: #334155;">${fechaHoraStr}</span>
                </div>
                <div style="margin-bottom: 8px;">
                  <span style="font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; display: block;">No. de Recibo / Folio:</span>
                  <span style="font-weight: 700; color: #2563eb;">#${pagoData.numeroRecibo}</span>
                </div>
                ${pagoData.aplicaGarantia ? `
                <div style="margin-bottom: 8px;">
                  <span style="font-size: 11px; font-weight: 700; color: #b45309; text-transform: uppercase; display: block;">Garantía:</span>
                  <span style="font-weight: 600; color: #b45309;">Aplica Garantía</span>
                </div>` : ''}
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
        });

        if (confirmResult.isConfirmed) {
          this.procesarPagoEnServidor(pagoData);
        }
      }
    });
  }

  procesarPagoEnServidor(pagoData: any): void {
    Swal.fire({
      title: 'Procesando...',
      text: 'Guardando el pago del cliente',
      allowOutsideClick: false,
      didOpen: () => {
        Swal.showLoading();
      }
    });

    pagoData.fechaPago = new Date();

    // Adjuntar ubicación si está disponible (permiso ya solicitado al arrancar)
    const coords = this.locationService.getCurrentCoords();
    if (coords) {
      pagoData.ubicacion = coords;
    }

    // Usamos registrarPago (POST) en el Service en lugar de actualizarCredito (PUT)
    this.clienteService.registrarPago(this.creditoActivo._id, pagoData).subscribe({
      next: (res) => {
        const isOffline = res.offline;
        const message = isOffline
          ? 'El pago se ha guardado localmente (Sin internet) y se subirá automáticamente.'
          : (pagoData.aplicaGarantia && res?.msg)
            ? res.msg
            : 'Se abonaron $' + pagoData.montoPagado + ' correctamente.';
        Swal.fire({
          icon: 'success',
          title: isOffline ? 'Guardado Local' : '¡Pago Registrado!',
          text: message,
          timer: 3000,
          showConfirmButton: false
        });

        // Refrescar datos para que se vea el nuevo pago
        this.cargarDatos();
      },
      error: (err) => {
        console.error('Error al registrar pago individual:', err);
        Swal.fire({
          icon: 'error',
          title: 'Error',
          text: err.error?.msg || err.message || 'No se pudo registrar el pago. Intenta de nuevo.'
        });
      }
    });
  }

  toggleValidacionCliente(): void {
    if (!this.cliente || !this.cliente._id) return;
    const nuevoEstado = !this.cliente.validada;
    this.clienteService.validarCliente(this.cliente._id, nuevoEstado).subscribe({
      next: (res: any) => {
        this.cliente.validada = res?.validada ?? nuevoEstado;
        this.cliente.validadaPor = res?.validadaPor ?? (nuevoEstado ? this.asesorName : null);
        this.cliente.fechaValidacion = res?.fechaValidacion ?? (nuevoEstado ? new Date() : null);
        this.cdr.detectChanges();
      },
      error: (err: any) => {
        console.error('Error al validar hoja individual:', err);
        Swal.fire('Error', 'No se pudo actualizar la validación de la hoja.', 'error');
      }
    });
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

  async vistaPreviaIndividual(): Promise<void> {
    if (!this.cliente) return;

    const ciclo = Number(this.creditoActivo?.ciclo) || Number(this.cliente.cicloActual) || 1;
    const totalSemanas = Number(this.creditoActivo?.semanas) || Number(this.cliente.plazoSemanas) || 16;
    const opciones = this.generarOpcionesSemanas(totalSemanas);
    const optionsHtml = Object.entries(opciones)
      .map(([val, label]) => `<option value="${val}">${label}</option>`)
      .join('');

    const { value: formValues, isConfirmed } = await Swal.fire({
      title: 'Vista Previa Individual (Solo Lectura)',
      html: `
        <div style="text-align: left; padding-top: 8px;">
          <p style="font-size: 13px; color: #64748b; margin-bottom: 14px;">
            Cliente: <strong style="color: #1e293b;">${this.cliente.nombre || 'Sin Nombre'} ${this.cliente.apellidos || ''}</strong>
          </p>
          <div style="margin-bottom: 16px;">
            <label style="display: block; font-size: 11px; font-weight: 700; color: #475569; text-transform: uppercase; margin-bottom: 4px;">Tipo de Hoja</label>
            <select id="swal-tipo-hoja-ind-det" style="width: 100%; padding: 8px 12px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 14px; background-color: #fff;">
              <option value="llena">Hoja Llena (con datos)</option>
              <option value="vacia">Hoja Vacía (en blanco)</option>
            </select>
          </div>
          <div>
            <label style="display: block; font-size: 11px; font-weight: 700; color: #475569; text-transform: uppercase; margin-bottom: 4px;">Rango de Semanas (${totalSemanas} semanas)</label>
            <select id="swal-rango-semanas-ind-det" style="width: 100%; padding: 8px 12px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 14px; background-color: #fff;">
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
        const tipoElem = document.getElementById('swal-tipo-hoja-ind-det') as HTMLSelectElement;
        const rangoElem = document.getElementById('swal-rango-semanas-ind-det') as HTMLSelectElement;
        return {
          tipo: tipoElem ? tipoElem.value : 'llena',
          rango: rangoElem ? rangoElem.value : 'completa'
        };
      }
    });

    if (isConfirmed && formValues) {
      const estadoGrupo = this.cliente.estadoGrupo ? `&estadoGrupo=${this.cliente.estadoGrupo}` : '';
      let url = `${environment.apiUrl}/creditos/hoja-control-individual/${this.cliente._id}/${ciclo}?preview=true${estadoGrupo}`;
      if (formValues.tipo === 'llena') {
        url += '&llena=true';
      }
      if (formValues.rango !== 'completa') {
        const { inicio, fin } = this.obtenerRangoSemanas(formValues.rango, totalSemanas);
        url += `&semanaInicio=${inicio}&semanaFin=${fin}`;
      }
      this.abrirModalPreview(url, `${this.cliente.nombre || 'Cliente'} (Ciclo ${ciclo})`);
    }
  }

  abrirModalPreview(url: string, nombre: string): void {
    this.previewClienteNombre = nombre;
    this.previewUrl = url;
    this.previewSafeUrl = this.sanitizer.bypassSecurityTrustResourceUrl(`${url}#toolbar=0`);
    this.cdr.detectChanges();
  }

  cerrarPreview(): void {
    this.previewUrl = null;
    this.previewSafeUrl = null;
    this.previewClienteNombre = '';
    this.cdr.detectChanges();
  }

  abrirEnNuevaPestana(): void {
    if (this.previewUrl) {
      window.open(`${this.previewUrl}#toolbar=0`, '_blank');
    }
  }

  volver(): void {
    this.router.navigate(['/clientes-asesor']);
  }

  irAInicio(): void {
    this.router.navigate(['/home-asesor']);
  }

  irAGrupos(): void {
    this.router.navigate(['/grupos-asesor']);
  }

  logout(): void {
    this.authService.logout();
    this.router.navigate(['/login']);
  }
}

