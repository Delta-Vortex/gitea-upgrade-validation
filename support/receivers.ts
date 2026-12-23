import http from 'node:http';
import net from 'node:net';
import { waitFor } from './process.ts';

export interface Mail {
  /** The command as it was sent, e.g. `MAIL FROM:<gitea@example.test>`. */
  mailCommand: string;
  accepted: boolean;
  recipients: string[];
  data: string;
}

/**
 * A small mail server. RFC 5321 demands angle brackets around the sender address. Some real servers
 * refuse a mail without them, others are tolerant. `strict` selects which kind this one is.
 */
export class MailServer {
  strict = false;
  readonly mails: Mail[] = [];
  private readonly server = net.createServer((socket) => this.serve(socket));

  async start(port: number): Promise<void> {
    await new Promise<void>((resolve, reject) => this.server.once('error', reject).listen(port, '0.0.0.0', resolve));
  }

  async stop(): Promise<void> {
    await new Promise((resolve) => this.server.close(resolve));
  }

  async waitForMail(what: string, matches: (mail: Mail) => boolean, seconds = 20): Promise<Mail> {
    return waitFor(`Mail: ${what}`, async () => this.mails.find(matches), seconds);
  }

  private serve(socket: net.Socket): void {
    let buffer = '';
    let mail: Mail | undefined;
    let inData = false;
    const reply = (text: string) => socket.write(`${text}\r\n`);
    socket.on('error', () => {});
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      while (true) {
        const terminator = inData ? '\r\n.\r\n' : '\r\n';
        const end = buffer.indexOf(terminator);
        if (end < 0) return;
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + terminator.length);
        if (inData) {
          mail!.data = line;
          this.mails.push(mail!);
          mail = undefined;
          inData = false;
          reply('250 OK');
          continue;
        }
        const command = line.toUpperCase();
        if (command.startsWith('EHLO') || command.startsWith('HELO')) reply('250 mail.example.test');
        else if (command.startsWith('MAIL FROM')) {
          mail = { mailCommand: line, accepted: !this.strict || /^MAIL FROM:<[^<>\s]*>( .*)?$/i.test(line), recipients: [], data: '' };
          if (mail.accepted) reply('250 OK');
          else {
            this.mails.push(mail);
            reply('501 5.5.4 Syntax: MAIL FROM:<address>');
          }
        } else if (command.startsWith('RCPT TO')) {
          mail?.recipients.push(/<([^>]*)>/.exec(line)?.[1] ?? line);
          reply('250 OK');
        } else if (command === 'DATA') {
          inData = true;
          reply('354 End with .');
        } else if (command === 'QUIT') {
          reply('221 Bye');
          socket.end();
        } else reply('250 OK');
      }
    });
    reply('220 mail.example.test ESMTP');
  }
}

export interface Delivery {
  headers: http.IncomingHttpHeaders;
  body: string;
}

/** Collects webhook deliveries. */
export class WebhookServer {
  readonly deliveries: Delivery[] = [];
  private readonly server = http.createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      this.deliveries.push({ headers: request.headers, body });
      response.end('ok');
    });
  });

  async start(port: number): Promise<void> {
    await new Promise<void>((resolve, reject) => this.server.once('error', reject).listen(port, '0.0.0.0', resolve));
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }
}
