/** Hasta este tamaño un adjunto de correo se baja por zerosoft; uno más grande se abre en Gmail. Lo usan el servidor y la pantalla. */
export const EMAIL_ATTACHMENT_MAX_BYTES = 4 * 1024 * 1024;

/**
 * Lo más que suman los adjuntos de un correo que se manda: Gmail acepta 25 MB en total, y el base64 con sus cortes de
 * línea agrega algo más de un tercio (17 MB quedan en unos 23,3 MB, con lugar para el texto y los encabezados).
 */
export const EMAIL_SEND_MAX_BYTES = 17 * 1024 * 1024;
