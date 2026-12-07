/**
 * Identificadores para el folio:
 *  - De Corazón: SDU-
 *  - Lealtad: SMA-
 *  - Experiencias: DHEXP-
 *  - Sinergia: DHSING-
 *  - Mejorando Familias: SLPZ-
 *  - Cumpliendo Sueños: VIC-
 *  - Querétaro: QRO-
 *  - Test: TEST-
 */

function normalizarTexto(txt: any): string {
  if (!txt) return '';
  return String(txt)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function extraerId(val: any): string {
  if (!val) return '';
  if (typeof val === 'object') {
    return String(val._id || val.id || val.$oid || '').trim();
  }
  return String(val).trim();
}

export function obtenerSiglasRecibo(coordinacion: any, coordinacionesList: any[] = []): string {
  if (!coordinacion) return '';

  // 1. Si viene el campo explícito siglasRecibo en el objeto
  if (typeof coordinacion === 'object' && coordinacion.siglasRecibo) {
    const s = String(coordinacion.siglasRecibo).trim().toUpperCase();
    if (s) return s.endsWith('-') ? s : `${s}-`;
  }

  // 2. Si tenemos catálogo de coordinaciones, intentar resolver por ID o nombre
  if (Array.isArray(coordinacionesList) && coordinacionesList.length > 0) {
    const coordId = extraerId(coordinacion);
    const coordNorm = normalizarTexto(typeof coordinacion === 'object' ? (coordinacion.nombre || coordId) : coordinacion);
    const encontrada = coordinacionesList.find((c: any) => {
      const cId = extraerId(c);
      if (coordId && cId && cId === coordId) return true;
      const cNorm = normalizarTexto(c?.nombre);
      return Boolean(coordNorm && cNorm && cNorm === coordNorm);
    });

    if (encontrada) {
      if (encontrada.siglasRecibo) {
        const s = String(encontrada.siglasRecibo).trim().toUpperCase();
        if (s) return s.endsWith('-') ? s : `${s}-`;
      }
      const porNombre = mapearSiglasPorNombre(encontrada.nombre || encontrada.municipio);
      if (porNombre) return porNombre;
    }
  }

  // 3. Resolver directamente por nombre/municipio en el objeto o string
  const raw = typeof coordinacion === 'object'
    ? (coordinacion.nombre || coordinacion.municipio || '')
    : String(coordinacion);
  return mapearSiglasPorNombre(raw);
}

function mapearSiglasPorNombre(nombreRaw: any): string {
  const norm = normalizarTexto(nombreRaw);
  if (!norm) return '';

  if (norm.includes('corazon')) return 'SDU-';
  if (norm.includes('lealtad')) return 'SMA-';
  if (norm.includes('experiencias')) return 'DHEXP-';
  if (norm.includes('sinergia')) return 'DHSING-';
  if (norm.includes('mejorando familias')) return 'SLPZ-';
  if (norm.includes('cumpliendo suenos')) return 'VIC-';
  if (norm.includes('queretaro')) return 'QRO-';
  if (norm.includes('test')) return 'TEST-';

  return '';
}

/**
 * Extrae únicamente los dígitos de un folio, quitando las siglas si ya vienen incluidas.
 */
export function extraerSoloDigitosRecibo(valor: any, siglas: string = ''): string {
  if (valor === undefined || valor === null) return '';
  let str = String(valor).trim();
  if (siglas && str.toUpperCase().startsWith(siglas.toUpperCase())) {
    str = str.slice(siglas.length);
  }
  return str.replace(/\D/g, '');
}

/**
 * Combina las siglas de la coordinación con los números ingresados por el usuario.
 * Ej: ('222222', 'SMA-') -> 'SMA-222222'
 */
export function formatearReciboConSiglas(valor: any, siglas: string = ''): string {
  const digitos = extraerSoloDigitosRecibo(valor, siglas);
  if (!digitos) return '';
  const prefijo = (siglas || '').trim().toUpperCase();
  if (!prefijo) return digitos;
  const prefijoNormalizado = prefijo.endsWith('-') ? prefijo : `${prefijo}-`;
  return `${prefijoNormalizado}${digitos}`;
}
