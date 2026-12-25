import { DesckribeError } from '../engine/errors.js';

export interface Args {
  command: 'help' | 'version' | 'set-token' | 'clear-token' | 'package';
  pkg?: string;
  /** Present when --migrate was given; holds up to two versions. */
  migrate?: string[];
}

const COMMANDS: Record<string, Args['command']> = {
  '--set-ai-token': 'set-token',
  '--clear-ai-token': 'clear-token',
  '--help': 'help',
  '-h': 'help',
  '--version': 'version',
  '-v': 'version',
};

export function parseArgs(argv: string[]): Args {
  const args: Args = { command: 'package' };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];

    if (arg in COMMANDS) {
      args.command = COMMANDS[arg];
    } else if (arg === '--migrate') {
      args.migrate = [];
      while (args.migrate.length < 2 && /^v?\d/.test(argv[i + 1] ?? '')) {
        args.migrate.push(argv[++i]);
      }
    } else if (arg.startsWith('-')) {
      throw new DesckribeError(`Unknown option: ${arg}`);
    } else if (args.pkg) {
      throw new DesckribeError(`Unexpected argument: ${arg}`);
    } else {
      args.pkg = arg;
    }
  }

  return args;
}
