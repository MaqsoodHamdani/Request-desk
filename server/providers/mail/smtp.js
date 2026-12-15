import nodemailer from 'nodemailer';

/** @param {{smtpUrl: string, mailFrom: string, reviewerEmail: string}} config */
export function makeSmtpMail({ smtpUrl, mailFrom, reviewerEmail }) {
  const url = new URL(smtpUrl);
  const transport = nodemailer.createTransport({
    host: url.hostname,
    port: Number(url.port) || (url.protocol === 'smtps:' ? 465 : 587),
    secure: url.protocol === 'smtps:',
    auth: url.username ? { user: decodeURIComponent(url.username), pass: decodeURIComponent(url.password) } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  const from = mailFrom || (url.username.includes('%40') || url.username.includes('@') ? decodeURIComponent(url.username) : reviewerEmail);
  return {
    name: 'smtp',
    async send({ to, subject, text }) {
      await transport.sendMail({ from: { name: 'Request desk', address: from }, to, subject, text });
      return 'sent';
    },
  };
}
