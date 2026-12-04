#!/usr/bin/env bash
set -uo pipefail

###############################################################################
# run_dev.sh – one-command bootstrap for the OutcomeGraph dev environment
#
# Starts:  Django backend  |  Next.js frontend
# Stop:    Ctrl-C (all child processes are cleaned up automatically)
###############################################################################

ROOT_DIR="$(cd "$(dirname "$0")" && pwd -P)"
BACKEND_DIR="$ROOT_DIR/backend"
FRONTEND_DIR="$ROOT_DIR/frontend"
VENV_DIR="$BACKEND_DIR/.venv"

# ── Load environment variables ──────────────────────────────────────────────
if [ -f "$ROOT_DIR/.env" ]; then
    # Use allexport to ensure all variables in .env are exported to child processes
    set -a
    source "$ROOT_DIR/.env"
    set +a
fi

# ── Colours for log lines ───────────────────────────────────────────────────
RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[0;33m'
BLUE='\033[0;34m'; CYAN='\033[0;36m'; NC='\033[0m'
BG_RED='\033[41m'; WHITE='\033[1;37m'

log()  { echo -e "${GREEN}[run_dev]${NC} $*"; }
warn() { echo -e "${YELLOW}[run_dev]${NC} $*"; }
err()  { echo -e "${RED}[run_dev]${NC} $*" >&2; }
alert() { echo -e "${BG_RED}${WHITE}[ALERT]${NC}${BG_RED}${WHITE} $* ${NC}"; }

# ── Cleanup on exit ─────────────────────────────────────────────────────────
PIDS=()
TAIL_PIDS=()
cleanup() {
    log "Shutting down…"
    # Kill log tailers first (they hold file descriptors)
    for pid in "${TAIL_PIDS[@]}"; do
        kill "$pid" 2>/dev/null && wait "$pid" 2>/dev/null || true
    done
    for pid in "${PIDS[@]}"; do
        kill "$pid" 2>/dev/null && wait "$pid" 2>/dev/null || true
    done
    log "All processes stopped."
}
trap cleanup EXIT INT TERM

###############################################################################
# 1. Pre-flight checks
###############################################################################
log "Checking prerequisites…"

# Local development settings: debug on, no SECRET_KEY needed.
export DEBUG=true

# Python
if ! command -v python3 &>/dev/null; then
    err "python3 is not installed. Please install Python 3.12 or newer."
    exit 1
fi

# Node / npm
if ! command -v node &>/dev/null || ! command -v npm &>/dev/null; then
    err "node/npm is not installed. Please install Node.js 22 or newer."
    exit 1
fi

# Ensure Google API Key is set
if [ -z "${GOOGLE_API_KEY:-}" ]; then
    alert "GOOGLE_API_KEY is missing — Syllabus extraction (AI) will not work."
    echo ""
    warn "Get a free API key at: https://aistudio.google.com/app/apikey"
    echo ""
    read -rp "  Enter your Google AI Studio API key (or press Enter to skip): " GOOGLE_API_KEY
    if [ -n "$GOOGLE_API_KEY" ]; then
        # Save to .env so it persists for future runs
        echo "GOOGLE_API_KEY=$GOOGLE_API_KEY" >> "$ROOT_DIR/.env"
        log "Saved GOOGLE_API_KEY to .env"
        export GOOGLE_API_KEY
    else
        warn "Skipped — AI features will be unavailable."
    fi
    echo ""
fi

###############################################################################
# 2. Backend – Python venv, dependencies, migrations, runserver
###############################################################################
log "Setting up backend…"

# Create virtualenv if missing
if [ ! -d "$VENV_DIR" ]; then
    log "Creating Python virtual environment…"
    python3 -m venv "$VENV_DIR"
fi

# Activate venv
source "$VENV_DIR/bin/activate"

# Install / upgrade deps
log "Installing Python dependencies…"
pip3 install --quiet --upgrade pip || { err "pip upgrade failed."; exit 1; }
pip3 install --quiet -r "$BACKEND_DIR/requirements.txt" || {
    err "Failed to install Python dependencies."
    err "Try: pip3 install -r \"$BACKEND_DIR/requirements.txt\""
    exit 1
}

# Run migrations
log "Running Django migrations…"
python3 "$BACKEND_DIR/manage.py" migrate --no-input || {
    err "Django migrations failed."
    exit 1
}

# Create department head if none exists
HAS_DEPT_HEAD=$(python3 "$BACKEND_DIR/manage.py" shell -c \
    "from users.models import User; print(User.objects.filter(role='department_head').exists())" 2>>"$ROOT_DIR/django-shell.log" | tail -1)

if [ "$HAS_DEPT_HEAD" = "False" ]; then
    warn "No Department Head found. Let's create one."
    echo ""
    read -rp "  Dept Head username: " DH_USERNAME
    read -rp "  Dept Head email:    " DH_EMAIL
    while true; do
        read -rsp "  Dept Head password: " DH_PASSWORD
        echo ""
        read -rsp "  Confirm password:   " DH_PASSWORD2
        echo ""
        if [ "$DH_PASSWORD" = "$DH_PASSWORD2" ]; then
            break
        fi
        warn "Passwords do not match. Try again."
    done
    DH_USERNAME="$DH_USERNAME" DH_EMAIL="$DH_EMAIL" DH_PASSWORD="$DH_PASSWORD" \
        python3 "$BACKEND_DIR/manage.py" shell -c "
import os
from users.models import User
User.objects.create_superuser(
    username=os.environ['DH_USERNAME'],
    email=os.environ['DH_EMAIL'],
    password=os.environ['DH_PASSWORD'],
    role='department_head',
)
print('Department Head created successfully.')
"
    echo ""
else
    log "Department Head already exists – skipping creation."
fi

# Export LLM env vars for Google AI Studio
export LLM_API_URL="https://generativelanguage.googleapis.com/v1beta/openai/"
export LLM_MODEL="gemini-3.1-flash-lite"
export LLM_API_KEY="${GOOGLE_API_KEY:-}"

# Start Django dev server
BACKEND_LOG="$ROOT_DIR/backend-server.log"
log "Starting Django backend on http://127.0.0.1:8000 …"
python3 "$BACKEND_DIR/manage.py" runserver 127.0.0.1:8000 >>"$BACKEND_LOG" 2>&1 &
BACKEND_PID=$!
PIDS+=($BACKEND_PID)
# Brief pause then check the process is still alive
sleep 2
if ! kill -0 "$BACKEND_PID" 2>/dev/null; then
    err "Django backend failed to start. Check $BACKEND_LOG for details."
    alert "Backend startup FAILED — continuing so frontend can start, but things will not work."
fi

###############################################################################
# 3. Frontend – npm install & dev server
###############################################################################
log "Setting up frontend…"

cd "$FRONTEND_DIR"

log "Installing Node dependencies…"
npm install --silent || {
    err "npm install failed."
    err "Try: npm install"
    exit 1
}

FRONTEND_LOG="$ROOT_DIR/frontend-server.log"
log "Starting Next.js frontend on http://localhost:3000 …"
# Suppress deprecation warnings from Node.js (e.g. module.register) to prevent terminal spam and CPU overhead
export NODE_OPTIONS="--no-deprecation"
npm run dev >>"$FRONTEND_LOG" 2>&1 &
FRONTEND_PID=$!
PIDS+=($FRONTEND_PID)
sleep 3
if ! kill -0 "$FRONTEND_PID" 2>/dev/null; then
    err "Next.js frontend failed to start. Check $FRONTEND_LOG for details."
    alert "Frontend startup FAILED."
fi

cd "$ROOT_DIR"

# ── Stream logs to terminal with service prefixes ────────────────────────
sleep 1   # let both servers produce some initial output
log "Streaming logs — you'll see [backend] and [frontend] lines below."
tail -f "$BACKEND_LOG" 2>/dev/null | sed 's/^/[backend]  /' &
TAIL_PIDS+=($!)
tail -f "$FRONTEND_LOG" 2>/dev/null | sed 's/^/[frontend] /' &
TAIL_PIDS+=($!)

###############################################################################
# 4. Ready
###############################################################################
echo ""
echo -e "${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "${GREEN}  OutcomeGraph dev environment is running${NC}"
echo -e "${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "  Frontend :  ${BLUE}http://localhost:3000${NC}"
echo -e "  Backend  :  ${BLUE}http://127.0.0.1:8000${NC}"
echo -e "  Admin    :  ${BLUE}http://127.0.0.1:8000/admin/${NC}"
echo -e "  LLM      :  ${YELLOW}Google AI Studio ($LLM_MODEL)${NC}"
echo -e "${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "  Press ${RED}Ctrl-C${NC} to stop all services."
echo ""

# ── Monitor processes and report any unexpected exits ─────────────────────
# (bash 3.2-compatible — no associative arrays)
service_name_for_pid() {
    case "$1" in
        $BACKEND_PID)  echo "Django backend   (log: $BACKEND_LOG)" ;;
        $FRONTEND_PID) echo "Next.js frontend (log: $FRONTEND_LOG)" ;;
        *)             echo "unknown process (PID $1)" ;;
    esac
}

while true; do
    alive_pids=()
    for pid in "${PIDS[@]}"; do
        [ -z "$pid" ] && continue
        if kill -0 "$pid" 2>/dev/null; then
            alive_pids+=("$pid")
        else
            name=$(service_name_for_pid "$pid")
            err "$name exited unexpectedly."
            alert "Check the log file above for details."
        fi
    done
    PIDS=("${alive_pids[@]+"${alive_pids[@]}"}")
    if [ ${#PIDS[@]} -eq 0 ]; then
        err "All processes have exited."
        exit 1
    fi
    sleep 2
done
