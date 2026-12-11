#!/usr/bin/env python3
import errno
import os
import pty
import select
import signal
import sys
import termios
import time


def parse_arguments(arguments):
    if "--" not in arguments:
        raise SystemExit(
            "usage: pty_driver.py [--approve ACTION]... [--timeout SECONDS] -- COMMAND [ARG ...]"
        )
    divider = arguments.index("--")
    options = arguments[:divider]
    command = arguments[divider + 1 :]
    approvals = []
    timeout = 120
    index = 0
    while index < len(options):
        option = options[index]
        if option == "--approve" and index + 1 < len(options):
            approvals.append(options[index + 1])
            index += 2
        elif option == "--timeout" and index + 1 < len(options):
            timeout = float(options[index + 1])
            index += 2
        else:
            raise SystemExit(f"unknown or incomplete option: {option}")
    if not command:
        raise SystemExit("missing command")
    if timeout <= 0:
        raise SystemExit("--timeout must be positive")
    return approvals, timeout, command


def signal_child(child_pid, signum):
    try:
        os.killpg(child_pid, signum)
    except ProcessLookupError:
        pass


def main():
    approvals, timeout, command = parse_arguments(sys.argv[1:])
    allowed_approvals = list(approvals)
    child_pid, master_fd = pty.fork()
    if child_pid == 0:
        try:
            os.execvpe(command[0], command, os.environ)
        except OSError as error:
            os.write(2, f"Could not start command: {error}\n".encode())
            os._exit(127)

    termios.tcsetwinsize(master_fd, (40, 120))
    os.set_blocking(master_fd, False)
    output = bytearray()
    approval_index = 0
    scan_offset = 0
    unexpected_approval = False
    exit_status = None
    deadline = time.monotonic() + timeout

    while exit_status is None:
        if time.monotonic() >= deadline:
            signal_child(child_pid, signal.SIGTERM)
            time.sleep(0.5)
            signal_child(child_pid, signal.SIGKILL)
            _, status = os.waitpid(child_pid, 0)
            exit_status = 124
            break

        child, status = os.waitpid(child_pid, os.WNOHANG)
        if child:
            exit_status = os.waitstatus_to_exitcode(status)

        ready, _, _ = select.select([master_fd], [], [], 0.1)
        if not ready:
            continue
        try:
            chunk = os.read(master_fd, 65536)
        except OSError as error:
            if error.errno == errno.EIO:
                break
            raise
        if not chunk:
            break
        output.extend(chunk)
        if len(output) > 2 * 1024 * 1024:
            signal_child(child_pid, signal.SIGTERM)
            exit_status = 125
            break

        while True:
            marker = output.find(b"Permission required: ", scan_offset)
            if marker < 0:
                break
            prompt_end = output.find(b"Allow? [y/N]", marker)
            if prompt_end < 0:
                break
            action = output[
                marker + len(b"Permission required: ") : prompt_end
            ].strip()
            expected_action = next(
                (
                    expected
                    for expected in allowed_approvals
                    if expected.encode() == action
                ),
                None,
            )
            if expected_action is not None:
                os.write(master_fd, b"y\n")
                allowed_approvals.remove(expected_action)
            else:
                unexpected_approval = True
                os.write(master_fd, b"n\n")
            scan_offset = prompt_end + len(b"Allow? [y/N]")

    if exit_status is None:
        _, status = os.waitpid(child_pid, 0)
        exit_status = os.waitstatus_to_exitcode(status)
    try:
        while True:
            chunk = os.read(master_fd, 65536)
            if not chunk:
                break
            output.extend(chunk)
    except OSError as error:
        if error.errno != errno.EIO:
            raise
    finally:
        os.close(master_fd)

    sys.stdout.buffer.write(output)
    sys.stdout.buffer.flush()
    if unexpected_approval:
        print("\nDenied an approval not explicitly expected by this test.", file=sys.stderr)
        return 126
    return exit_status


if __name__ == "__main__":
    raise SystemExit(main())
