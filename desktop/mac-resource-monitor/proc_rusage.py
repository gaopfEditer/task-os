"""macOS libproc proc_pid_rusage (RUSAGE_INFO_V4) helpers."""
from __future__ import annotations

import ctypes
import ctypes.util
import sys
from typing import Any

RUSAGE_INFO_V4 = 4

_lib: Any = None


def _libproc():
    global _lib
    if _lib is not None:
        return _lib
    if sys.platform != "darwin":
        return None
    path = ctypes.util.find_library("proc")
    if not path:
        return None
    lib = ctypes.CDLL(path)
    lib.proc_pid_rusage.argtypes = [
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_void_p,
        ctypes.POINTER(ctypes.c_int),
    ]
    lib.proc_pid_rusage.restype = ctypes.c_int
    lib.proc_pidpath.argtypes = [ctypes.c_int, ctypes.c_void_p, ctypes.c_uint32]
    lib.proc_pidpath.restype = ctypes.c_int
    _lib = lib
    return lib


def pid_executable(pid: int) -> str:
    lib = _libproc()
    if not lib:
        return ""
    buf = ctypes.create_string_buffer(4096)
    if lib.proc_pidpath(pid, buf, len(buf)) <= 0:
        return ""
    return buf.value.decode("utf-8", "replace")


class _RUsageInfoV4(ctypes.Structure):
    """Layout matches macOS rusage_info_v4 (fields through disk IO)."""

    _fields_ = [
        ("ri_uuid", ctypes.c_uint8 * 16),
        ("ri_user_time", ctypes.c_uint64),
        ("ri_system_time", ctypes.c_uint64),
        ("ri_pkg_idle_wkups", ctypes.c_uint64),
        ("ri_interrupt_wkups", ctypes.c_uint64),
        ("ri_pageins", ctypes.c_uint64),
        ("ri_wired_size", ctypes.c_uint64),
        ("ri_resident_size", ctypes.c_uint64),
        ("ri_phys_footprint", ctypes.c_uint64),
        ("ri_proc_start_abstime", ctypes.c_uint64),
        ("ri_proc_exit_abstime", ctypes.c_uint64),
        ("ri_child_user_time", ctypes.c_uint64),
        ("ri_child_system_time", ctypes.c_uint64),
        ("ri_child_pkg_idle_wkups", ctypes.c_uint64),
        ("ri_child_interrupt_wkups", ctypes.c_uint64),
        ("ri_child_pageins", ctypes.c_uint64),
        ("ri_child_elapsed_abstime", ctypes.c_uint64),
        ("ri_thread_self_counts", ctypes.c_uint64 * 6),
        ("ri_bogus", ctypes.c_uint64 * 5),
        ("ri_memsize", ctypes.c_uint64),
        ("ri_mempeak", ctypes.c_uint64),
        ("ri_vmpeak", ctypes.c_uint64),
        ("ri_memreclaimed", ctypes.c_uint64),
        ("ri_pid", ctypes.c_uint64),
        ("ri_resident_size_peak", ctypes.c_uint64),
        ("ri_user_uuid", ctypes.c_uint8 * 16),
        ("ri_user_id", ctypes.c_uint64),
        ("ri_bogus2", ctypes.c_uint64 * 2),
        ("ri_diskio_bytesread", ctypes.c_uint64),
        ("ri_diskio_byteswritten", ctypes.c_uint64),
    ]


def pid_rusage_v4(pid: int) -> tuple[int, int, int] | None:
    """disk_bytes_written, phys_footprint_bytes, proc_start_abstime."""
    lib = _libproc()
    if not lib:
        return None
    size = ctypes.c_int(ctypes.sizeof(_RUsageInfoV4))
    info = _RUsageInfoV4()
    if lib.proc_pid_rusage(pid, RUSAGE_INFO_V4, ctypes.byref(info), ctypes.byref(size)) != 0:
        return None
    return (
        int(info.ri_diskio_byteswritten),
        int(info.ri_phys_footprint),
        int(info.ri_proc_start_abstime),
    )
