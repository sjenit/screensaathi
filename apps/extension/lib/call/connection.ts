// WebSocket client for /ws/call: JSON text frames + binary PCM frames.
import { parseServerMessage, type ClientMessage, type ServerMessage } from '../protocol';

export interface ConnectionHandlers {
  onOpen(): void;
  onMessage(msg: ServerMessage): void;
  onAudio(pcm: ArrayBuffer): void;
  onClose(info: { code: number; reason: string; wasClean: boolean }): void;
  /** A text frame that is not a valid ServerMessage. */
  onInvalid?(raw: string): void;
}

export type SocketFactory = (url: string) => WebSocket;

const defaultFactory: SocketFactory = (url) => new WebSocket(url);

export class CallConnection {
  private readonly ws: WebSocket;
  private closed = false;

  constructor(url: string, private readonly handlers: ConnectionHandlers, factory: SocketFactory = defaultFactory) {
    this.ws = factory(url);
    this.ws.binaryType = 'arraybuffer';
    this.ws.onopen = () => handlers.onOpen();
    this.ws.onmessage = (e: MessageEvent<string | ArrayBuffer>) => this.dispatch(e.data);
    this.ws.onclose = (e) => this.handleClose(e.code, e.reason, e.wasClean);
    // `error` is always followed by `close`; the close handler reports it.
    this.ws.onerror = null;
  }

  get isOpen(): boolean {
    return this.ws.readyState === WebSocket.OPEN;
  }

  send(msg: ClientMessage): boolean {
    if (!this.isOpen) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  sendAudio(frame: ArrayBuffer): boolean {
    if (!this.isOpen) return false;
    this.ws.send(frame);
    return true;
  }

  close(code = 1000, reason = 'client closed'): void {
    if (this.ws.readyState === WebSocket.CLOSING || this.ws.readyState === WebSocket.CLOSED) return;
    this.ws.close(code, reason);
  }

  private dispatch(data: string | ArrayBuffer): void {
    if (typeof data !== 'string') {
      this.handlers.onAudio(data);
      return;
    }
    const msg = parseServerMessage(data);
    if (msg) this.handlers.onMessage(msg);
    else this.handlers.onInvalid?.(data);
  }

  private handleClose(code: number, reason: string, wasClean: boolean): void {
    if (this.closed) return;
    this.closed = true;
    this.handlers.onClose({ code, reason, wasClean });
  }
}
