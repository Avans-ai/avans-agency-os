// Dos espacios separados del cliente real, exclusivos de la rama de prueba.
export const exampleSlug="aca-prueba-ejes";
export const practiceSlug="aca-prueba-bocetos";
export const examplePiece="PZA-PRUEBA-VIAJES";
export const isExampleSlug=(slug:string)=>slug===exampleSlug||slug===practiceSlug;
export const examplePieceUrl=(slug:string)=>"/v2/clientes/"+slug+"/contenido?seccion=calendario&pieza="+examplePiece;
