// Negocios de prueba de Páginas r6, parecidos a propósito (dos taquerías con el mismo menú, dos tamalerías, dos
// estéticas…), para la prueba de firmas. Datos inventados para las pruebas: ninguno es de una persona.
const p = (...xs) => xs.map(([nombre, precio, duracion]) => ({ nombre, precio, ...(duracion ? { duracion } : {}) }));
const TACOS = p(['Taco de pastor', 18], ['Taco de suadero', 18], ['Gringa de pastor', 45], ['Refresco', 25]);
const TAMALES = p(['Tamal verde', 25], ['Tamal rojo', 25], ['Atole de vainilla', 20]);
const CORTES = p(['Corte de dama', 150, '45 min'], ['Tinte', 450, '2 h'], ['Manicure', 150, '40 min']);
export const NEGOCIOS_PARECIDOS = [
  { nombre: 'Tacos El Güero', whatsapp: '55 0000 0101', productos: TACOS },
  { nombre: 'Tacos El Güerito', whatsapp: '55 0000 0102', productos: TACOS },
  { nombre: 'Taquería Los Primos', whatsapp: '55 0000 0103', productos: p(['Taco de bistec', 17], ['Taco de pastor', 17], ['Quesadilla de pastor', 40]) },
  { nombre: 'Tamales Doña Chayo', whatsapp: '55 0000 0104', productos: TAMALES },
  { nombre: 'Tamales Doña Chuy', whatsapp: '55 0000 0105', productos: TAMALES },
  { nombre: 'Gorditas La Güera', whatsapp: '55 0000 0106', productos: p(['Gordita de chicharrón', 20], ['Gordita de queso', 20], ['Agua de jamaica', 15]) },
  { nombre: 'Nieves Doña Mary', whatsapp: '55 0000 0107', productos: p(['Nieve de limón', 30], ['Paleta de fresa', 20], ['Agua de jamaica, litro', 35]) },
  { nombre: 'Panadería La Espiga', whatsapp: '55 0000 0108', productos: p(['Concha', 12], ['Cuernito', 14], ['Café de olla', 25]) },
  { tipo: 'servicio', nombre: 'Estética Lupita', whatsapp: '55 0000 0109', productos: CORTES },
  { tipo: 'servicio', nombre: 'Estética Lupe', whatsapp: '55 0000 0110', productos: CORTES },
  { tipo: 'servicio', nombre: 'Barbería El Chino', whatsapp: '55 0000 0111', productos: p(['Corte', 120, '30 min'], ['Barba', 80, '20 min']) },
  { tipo: 'servicio', nombre: 'Plomería Hernández', whatsapp: '55 0000 0112', productos: p(['Destape de drenaje', 450], ['Cambio de llave', 250]) },
  { tipo: 'servicio', nombre: 'Plomería Hernández e Hijos', whatsapp: '55 0000 0113', productos: p(['Destape de drenaje', 450], ['Cambio de llave', 250]) },
];
