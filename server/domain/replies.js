// The message a tenant gets when their request is done, in their language.
const TEXT = {
  en: (name) => `Hello${name ? ` ${name}` : ''}, the problem you reported has been dealt with and we have closed your request. If it is not fixed, please reply to this message.`,
  pt: (name) => `Olá${name ? ` ${name}` : ''}, o problema que nos comunicou foi resolvido e fechámos o seu pedido. Se não estiver resolvido, responda a esta mensagem.`,
  es: (name) => `Hola${name ? ` ${name}` : ''}, el problema que nos comunicó está resuelto y hemos cerrado su solicitud. Si no está resuelto, responda a este mensaje.`,
};
export const REPLY_SUBJECT = { en: 'Your request is done', pt: 'O seu pedido está concluído', es: 'Su solicitud está resuelta' };

/** @param {{fullName?: string|null, language?: string|null}} tenant */
export function doneReply({ fullName, language }) {
  const lang = language in TEXT ? language : 'en';
  return { language: lang, subject: REPLY_SUBJECT[lang], text: TEXT[lang](fullName?.split(' ')[0]) };
}
