"""Optional Windows tray. Both windows use the same authenticated loopback server."""
from pathlib import Path
import os
import subprocess
import threading
import webbrowser


def browser_path():
    for browser in ('Microsoft/Edge/Application/msedge.exe', 'Google/Chrome/Application/chrome.exe'):
        for var in ('ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA'):
            if os.environ.get(var):
                path = Path(os.environ[var]) / browser
                if path.is_file():
                    return path
    return None


def open_window(port, mini=False):
    url = f'http://127.0.0.1:{int(port)}/' + ('?mini=1' if mini else '')
    executable = browser_path()
    if executable:
        try:
            subprocess.Popen([str(executable), '--app=' + url,
                              '--window-size=' + ('440,720' if mini else '1300,850')])
            return
        except OSError:
            pass
    webbrowser.open(url, new=1)


def tray_image():
    from PIL import Image, ImageDraw
    icon = Image.new('RGBA', (128, 128))
    d = ImageDraw.Draw(icon)
    d.ellipse((2, 2, 126, 126), fill='#22574c')
    d.ellipse((67, 24, 97, 54), fill='#f6cf87')
    d.arc((7, 72, 121, 118), 200, 340, fill='#fff9e8', width=6)
    d.line([(42, 75), (48, 51), (41, 29)], fill='#fff9e8', width=6)
    d.ellipse((23, 43, 47, 58), fill='#fff9e8')
    d.ellipse((46, 34, 60, 50), fill='#fff9e8')
    d.line((42, 93, 86, 93), fill='#f6cf87', width=5)
    return icon.resize((64, 64), Image.Resampling.LANCZOS)


def attach(runtime, show=True):
    import pystray

    def stop(icon, item):
        if runtime.reloading:
            return
        icon.title = '槐安梦客 · 正在等待当前任务结束'
        runtime.desktop_quit = True
        runtime.reload()  # use the existing drain, with a normal worker exit code

    menu = pystray.Menu(
        pystray.MenuItem('打开槐安梦客', lambda: open_window(runtime.port), default=True),
        pystray.MenuItem('打开对话小窗', lambda: open_window(runtime.port, True)),
        pystray.Menu.SEPARATOR,
        pystray.MenuItem('退出并停止服务', stop))
    icon = pystray.Icon('HuaiAnDreamer', tray_image(), '槐安梦客', menu)
    ready = threading.Event()

    def setup(instance):
        instance.visible = True
        ready.set()

    threading.Thread(target=icon.run, args=(setup,), name='HuaiAnTray', daemon=True).start()
    if not ready.wait(6):
        icon.stop()
        raise RuntimeError('无法启动托盘')
    if show:
        open_window(runtime.port)
    return icon
