# AutoConnect for OpenCode Desktop

[Download for Windows](https://github.com/KorTinit/opencode-autoconnect/releases/latest/download/AutoConnect-Setup.exe) · [Releases and checksums](https://github.com/KorTinit/opencode-autoconnect/releases) · [На русском](README.ru.md)

**One OpenCode server, several ways to reach it.** AutoConnect automatically switches between your local network and remote HTTPS addresses while keeping your current chat open.

![Route menu in dark and light themes with example timings](preview-0.3.3.png)

Community GUI plugin for OpenCode Desktop 2.6.4 (experimental plugin API 1.22). English and Russian UI. [MIT license](LICENSE).

## When it helps

**You take your laptop out of the house.** At home, your laptop connects directly to your server over the LAN (5 ms). At the office, the LAN address is unreachable, so AutoConnect switches to an internet route (65 ms). Back home, it can switch back once the faster route wins two checks and the server has finished replying.

**You have two ways to reach the same server remotely.** If your primary tunnel goes down, AutoConnect switches to a working backup, such as a second tunnel or a reverse proxy. It uses HTTPS addresses you have already set up. You can keep working in the same chat.

```text
                   ┌── Home LAN ─────────┐
OpenCode Desktop ──┼── Primary tunnel ───┼── One OpenCode server
                   └── Backup tunnel ────┘
```

Add the server once, then use **+** on its card to add up to eight routes in total. Click the latency indicator to choose one manually. Turn off **Switch to fastest route** to keep your choice until the route fails. If you run another independent server, give it its own profile.

## Windows

1. Close OpenCode Desktop (2.6.4 or compatible). Run `AutoConnect-Setup.exe` from the release and choose **Install or update**. The installer is unsigned. Verify its origin and checksum before running it.
2. Open Desktop and review the permissions for AutoConnect: network access, server registration and OS secret storage.
3. Click the globe in the title bar. Enter a server name, route name, HTTPS origin and the server's OpenCode password in one form. Check and save. If verification fails, correct the highlighted error and try again.
4. On the server card click **+** to add another route. **Go to server** shows a different server on Home and is hidden for the current one. Click the latency number to switch routes or manage servers. **Settings → Servers → AutoConnect plugin** also provides access.
5. In **Manage servers** select a server. Use the pencil beside its name to rename it or **Password** to update its saved password. Each route has an edit button for its name and address and a trash button for removal. Switch away from the active route before removing it.

## Install from a GitHub repository

Run on the computer that runs Desktop:

```sh
opencode plugin add github:KorTinit/opencode-autoconnect
opencode plugin list
```

Alternatively copy the contents of `gui/` into `~/.config/opencode/plugins/opencode-autoconnect/` (or `$OPENCODE_CONFIG_DIR/plugins/opencode-autoconnect/` with a custom config directory). Use only one installation method.

## Trust and behavior

- Use password-protected HTTPS origins such as `https://server.example.org:8443`, without paths. Basic username: `opencode`. The endpoint must respond with 401 before login. Local connections require a trusted certificate matching the hostname.
- Only add routes you control. A new endpoint receives the password **before** its hostname and process ID can be compared with another working route. This consistency check cannot authenticate a malicious endpoint. Use separate servers for independent instances.
- Up to eight routes per server, subject to the OS keychain size limit. Profiles are stored in the OS keychain; the plugin index stores opaque IDs, revisions and a route number for manual mode. Desktop manages its own connection metadata.
- Health checks run on the Desktop computer approximately every 20 seconds, including inactive profiles. Switching routes does not resend chat messages. The indicator shows HTTPS response time in ms. A dash means no reading. Opening a different server shows its Home.
- After adding a route or detecting better connectivity, AutoConnect checks again after two seconds. The same route must win twice by at least 15 ms and 25%. A speed upgrade waits for this server's known chats to become idle. A confirmed outage can trigger failover during a reply.
- **Switch to fastest route** is on by default for each server. After a manual switch, comparisons resume after five seconds. Automatic switches have a one-minute cooldown unless a faster route becomes reachable.
- Turn it off to keep the current route across restarts. Manual changes and failover update the remembered route. All routes are still checked and can be used if the selected route fails. Turn it back on for an immediate comparison.
- To erase credentials, remove each server through **Manage servers** before uninstalling. Run the same Windows installer again for repair or removal. Manual installs can be removed by deleting the installed plugin folder. Package installs use `opencode plugin remove` with the installed package specifier.

## Build

Run `npm test` for simulated host tests, `npm pack` for the GUI package, or `makensis -INPUTCHARSET UTF8 setup.nsi` with NSIS 3 for Windows. No runtime npm dependencies.
