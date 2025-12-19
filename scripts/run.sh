#!/bin/bash
# =============================================================================
# Cryptonz Run Script
# =============================================================================

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"

cd "$PROJECT_ROOT"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

print_header() {
    echo -e "${BLUE}"
    echo "╔═══════════════════════════════════════════════════════════════╗"
    echo "║                    CRYPTONZ ARBITRAGE BOT                     ║"
    echo "╚═══════════════════════════════════════════════════════════════╝"
    echo -e "${NC}"
}

print_usage() {
    echo "Usage: ./scripts/run.sh [command]"
    echo ""
    echo "Commands:"
    echo "  setup       Install dependencies, build, and create .env"
    echo "  dev         Run bot in development mode (hot reload)"
    echo "  start       Run bot in production mode"
    echo "  build       Build all packages"
    echo "  infra       Start infrastructure (Redis + PostgreSQL)"
    echo "  infra:stop  Stop infrastructure"
    echo "  logs        Show infrastructure logs"
    echo "  clean       Clean build artifacts"
    echo "  help        Show this help message"
    echo ""
}

check_dependencies() {
    echo -e "${YELLOW}Checking dependencies...${NC}"

    if ! command -v node &> /dev/null; then
        echo -e "${RED}Error: Node.js is not installed${NC}"
        exit 1
    fi

    if ! command -v pnpm &> /dev/null; then
        echo -e "${RED}Error: pnpm is not installed${NC}"
        echo "Install with: npm install -g pnpm"
        exit 1
    fi

    if ! command -v docker &> /dev/null; then
        echo -e "${YELLOW}Warning: Docker is not installed (required for infrastructure)${NC}"
    fi

    echo -e "${GREEN}Dependencies OK${NC}"
}

check_env() {
    if [ ! -f .env ]; then
        echo -e "${YELLOW}Warning: .env file not found${NC}"
        echo "Run './scripts/run.sh setup' to create one"
        return 1
    fi
    return 0
}

cmd_setup() {
    echo -e "${BLUE}Setting up Cryptonz...${NC}"

    check_dependencies

    echo -e "${YELLOW}Installing dependencies...${NC}"
    pnpm install

    echo -e "${YELLOW}Building packages...${NC}"
    pnpm build

    if [ ! -f .env ]; then
        echo -e "${YELLOW}Creating .env from .env.example...${NC}"
        cp .env.example .env
        echo -e "${GREEN}Created .env file - please edit with your credentials${NC}"
    else
        echo -e "${GREEN}.env file already exists${NC}"
    fi

    echo ""
    echo -e "${GREEN}Setup complete!${NC}"
    echo ""
    echo "Next steps:"
    echo "  1. Edit .env with your exchange API credentials"
    echo "  2. Start infrastructure: ./scripts/run.sh infra"
    echo "  3. Run the bot: ./scripts/run.sh dev"
}

cmd_dev() {
    print_header
    check_dependencies
    check_env || exit 1

    echo -e "${GREEN}Starting bot in development mode...${NC}"
    echo ""
    pnpm dev
}

cmd_start() {
    print_header
    check_dependencies
    check_env || exit 1

    echo -e "${GREEN}Starting bot in production mode...${NC}"
    echo ""
    pnpm start
}

cmd_build() {
    echo -e "${BLUE}Building all packages...${NC}"
    pnpm build
    echo -e "${GREEN}Build complete!${NC}"
}

cmd_infra() {
    if ! command -v docker &> /dev/null; then
        echo -e "${RED}Error: Docker is required to run infrastructure${NC}"
        exit 1
    fi

    echo -e "${BLUE}Starting infrastructure (Redis + PostgreSQL)...${NC}"
    docker-compose up -d

    echo ""
    echo -e "${GREEN}Infrastructure started!${NC}"
    echo ""
    echo "Services:"
    echo "  - Redis:      localhost:6379"
    echo "  - PostgreSQL: localhost:5432"
    echo ""
    echo "View logs: ./scripts/run.sh logs"
}

cmd_infra_stop() {
    echo -e "${BLUE}Stopping infrastructure...${NC}"
    docker-compose down
    echo -e "${GREEN}Infrastructure stopped${NC}"
}

cmd_logs() {
    docker-compose logs -f
}

cmd_clean() {
    echo -e "${BLUE}Cleaning build artifacts...${NC}"
    pnpm clean
    echo -e "${GREEN}Clean complete!${NC}"
}

# Main
case "${1:-help}" in
    setup)
        cmd_setup
        ;;
    dev)
        cmd_dev
        ;;
    start)
        cmd_start
        ;;
    build)
        cmd_build
        ;;
    infra)
        cmd_infra
        ;;
    infra:stop)
        cmd_infra_stop
        ;;
    logs)
        cmd_logs
        ;;
    clean)
        cmd_clean
        ;;
    help|--help|-h)
        print_header
        print_usage
        ;;
    *)
        echo -e "${RED}Unknown command: $1${NC}"
        echo ""
        print_usage
        exit 1
        ;;
esac
