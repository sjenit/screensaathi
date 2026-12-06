import { CallConnection, type ConnectionHandlers } from './connection';

class FakeSocket {
  static last: FakeSocket;
  readyState: number = WebSocket.CONNECTING;
  binaryType = 'blob';
  sent: unknown[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: ((e: { code: number; reason: string; wasClean: boolean }) => void) | null = null;
  onerror: unknown = null;
  constructor(public url: string) {
    FakeSocket.last = this;
  }
  send(data: unknown) { this.sent.push(data); }
  close(code: number, reason: string) {
    this.readyState = WebSocket.CLOSED;
    this.onclose?.({ code, reason, wasClean: true });
  }
  open() {
    this.readyState = WebSocket.OPEN;
    this.onopen?.();
  }
}

function setup() {
  const handlers: ConnectionHandlers = {
    onOpen: vi.fn(), onMessage: vi.fn(), onAudio: vi.fn(), onClose: vi.fn(), onInvalid: vi.fn(),
  };
  const conn = new CallConnection('ws://x/ws/call', handlers, (url) => new FakeSocket(url) as unknown as WebSocket);
  return { conn, handlers, socket: FakeSocket.last };
}

describe('CallConnection', () => {
  it('uses arraybuffer binary frames and drops sends before open', () => {
    const { conn, socket } = setup();
    expect(socket.binaryType).toBe('arraybuffer');
    expect(conn.send({ type: 'end' })).toBe(false);
    socket.open();
    expect(conn.send({ type: 'end' })).toBe(true);
    expect(socket.sent).toEqual(['{"type":"end"}']);
  });

  it('demuxes JSON and binary frames', () => {
    const { handlers, socket } = setup();
    const pcm = new ArrayBuffer(4);
    socket.onmessage?.({ data: '{"type":"interrupted"}' });
    socket.onmessage?.({ data: pcm });
    socket.onmessage?.({ data: '{"type":"nope"}' });
    expect(handlers.onMessage).toHaveBeenCalledWith({ type: 'interrupted' });
    expect(handlers.onAudio).toHaveBeenCalledWith(pcm);
    expect(handlers.onInvalid).toHaveBeenCalledWith('{"type":"nope"}');
  });

  it('sends audio as binary frames', () => {
    const { conn, socket } = setup();
    socket.open();
    const frame = new ArrayBuffer(3200);
    conn.sendAudio(frame);
    expect(socket.sent[0]).toBe(frame);
  });

  it('reports close exactly once', () => {
    const { conn, handlers, socket } = setup();
    socket.open();
    conn.close();
    conn.close();
    socket.onclose?.({ code: 1006, reason: '', wasClean: false });
    expect(handlers.onClose).toHaveBeenCalledTimes(1);
    expect(handlers.onClose).toHaveBeenCalledWith({ code: 1000, reason: 'client closed', wasClean: true });
  });
});
