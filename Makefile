# =============================================================================
#  Ariseth - Makefile
#  `make` / `make help` lists every target with its description.
#
#  Useful variables (override: make build-app TAG=v1.2 NO_CACHE=1):
#    TAG       image tag (default: short git SHA, "-dirty" if uncommitted)
#    NO_CACHE  1 = build without layer cache
#    PULL      1 = always pull newer base images while building
#    SVC       service(s) for generic targets, e.g. make logs SVC=app
#    REGISTRY  registry prefix for push, e.g. REGISTRY=ghcr.io/user
# =============================================================================

SHELL        := /bin/bash
.DEFAULT_GOAL := help

APP_NAME     := ariseth
COMPOSE      ?= docker compose
SERVICES     := $(shell $(COMPOSE) config --services 2>/dev/null)
BUILD_SVCS   := app
APP_IMAGE    := ariseth-app

GIT_SHA      := $(shell git rev-parse --short HEAD 2>/dev/null || echo nogit)
GIT_DIRTY    := $(shell git diff --quiet HEAD 2>/dev/null || echo -dirty)
TAG          ?= $(GIT_SHA)$(GIT_DIRTY)
REGISTRY     ?=
NO_CACHE     ?= 0
PULL         ?= 0
SVC          ?=

export DOCKER_BUILDKIT=1
export COMPOSE_DOCKER_CLI_BUILD=1

BUILD_FLAGS := $(if $(filter 1,$(NO_CACHE)),--no-cache) $(if $(filter 1,$(PULL)),--pull)
LOAD_ENV    := set -a && . ./.env && set +a

# DB settings (from .env when present, with compose defaults)
-include .env
POSTGRES_DB   ?= ariseth
POSTGRES_USER ?= postgres
BACKUP_DIR    ?= backups

C_CYAN  := \033[36m
C_BOLD  := \033[1m
C_RESET := \033[0m

.PHONY: help
help: ## Show this help
	@printf "$(C_BOLD)Ariseth$(C_RESET)  (tag: $(TAG), services: $(SERVICES))\n"
	@awk 'BEGIN {FS = ":.*?## "} \
		/^##@/ { printf "\n$(C_BOLD)%s$(C_RESET)\n", substr($$0, 5); next } \
		/^[a-zA-Z0-9_%-]+:.*?## / { printf "  $(C_CYAN)%-22s$(C_RESET) %s\n", $$1, $$2 }' $(MAKEFILE_LIST)
	@printf "\nPer-service pattern targets: build-<svc> up-<svc> restart-<svc> logs-<svc> sh-<svc> stop-<svc>\n"

##@ Local development (no Docker for the app)

.PHONY: setup run test jar clean-gradle env-show
setup: ## Create .env from .env.example if missing
	@if [ ! -f .env ]; then cp .env.example .env && echo "Created .env"; fi

run: setup ## Run backend locally (port 3000), DB from docker (make db-up)
	$(LOAD_ENV) && ./gradlew bootRun --args="--server.port=3000"

test: setup ## Run backend tests
	$(LOAD_ENV) && ./gradlew test

jar: ## Build backend jar locally (skip tests)
	./gradlew bootJar -x test

clean-gradle: ## gradle clean
	./gradlew clean

env-show: setup ## Show relevant env variables
	@$(LOAD_ENV) && env | grep -E 'SECURITY_|DB_|APP_|POSTGRES_|DROPBOX_|SPRING_' | sed -E 's/(PASSWORD|SECRET)=.+/\1=*****/'

##@ Frontend (ariseth-web)

.PHONY: web-install web-start web-build web-test
web-install: ## npm ci in ariseth-web
	cd ariseth-web && npm ci

web-start: ## ng serve (dev server on :4200)
	cd ariseth-web && npm start

web-build: ## Production build of the frontend
	cd ariseth-web && npm run build

web-test: ## Frontend unit tests
	cd ariseth-web && npm test -- --watch=false

##@ Docker images

.PHONY: build rebuild build-tag images push
build: setup ## Build all buildable images (NO_CACHE=1, PULL=1 supported)
	$(COMPOSE) build $(BUILD_FLAGS) $(BUILD_SVCS)
	@$(MAKE) --no-print-directory build-tag

rebuild: ## Build all images from scratch (no cache, pull base images)
	@$(MAKE) --no-print-directory build NO_CACHE=1 PULL=1

build-%: setup ## Build a single service image, e.g. make build-app
	@if ! echo " $(BUILD_SVCS) " | grep -q " $* "; then \
		echo "Service '$*' has no build (buildable: $(BUILD_SVCS))"; exit 1; fi
	$(COMPOSE) build $(BUILD_FLAGS) $*
	@$(MAKE) --no-print-directory build-tag

build-tag: ## Tag ariseth-app:latest also as ariseth-app:$(TAG)
	@docker tag $(APP_IMAGE):latest $(APP_IMAGE):$(TAG) && echo "Tagged $(APP_IMAGE):$(TAG)"

images: ## List project images with sizes
	@docker images --format 'table {{.Repository}}\t{{.Tag}}\t{{.ID}}\t{{.CreatedSince}}\t{{.Size}}' \
		| awk 'NR==1 || /ariseth|postgres/'

push: ## Push app image to $(REGISTRY) as :$(TAG) and :latest
	@if [ -z "$(REGISTRY)" ]; then echo "Set REGISTRY, e.g. make push REGISTRY=ghcr.io/user"; exit 1; fi
	docker tag $(APP_IMAGE):$(TAG) $(REGISTRY)/$(APP_IMAGE):$(TAG)
	docker tag $(APP_IMAGE):$(TAG) $(REGISTRY)/$(APP_IMAGE):latest
	docker push $(REGISTRY)/$(APP_IMAGE):$(TAG)
	docker push $(REGISTRY)/$(APP_IMAGE):latest

##@ Docker Compose stack

.PHONY: up up-build down restart stop ps logs sh deploy update
up: setup ## Start the stack in background (SVC=... for a subset)
	$(COMPOSE) up -d $(SVC)

up-build: setup ## Rebuild + restart app, the running DB is left untouched (SVC=... to pick)
	$(COMPOSE) up -d --no-recreate --wait db
	$(COMPOSE) up -d --build --no-deps $(or $(SVC),$(BUILD_SVCS))

deploy: ## Rebuild app image (+SHA tag) and swap only the app container; DB keeps running
	@$(MAKE) --no-print-directory build-app
	$(COMPOSE) up -d --no-recreate --wait db
	$(COMPOSE) up -d --no-deps --force-recreate app

update: deploy ## Alias for deploy

down: ## Stop and remove containers (volumes kept)
	$(COMPOSE) down

stop: ## Stop containers without removing them (SVC=...)
	$(COMPOSE) stop $(SVC)

restart: ## Restart containers (SVC=...)
	$(COMPOSE) restart $(SVC)

ps: ## Show container status
	$(COMPOSE) ps

logs: ## Follow logs (SVC=..., default all)
	$(COMPOSE) logs -f --tail=200 $(SVC)

sh: ## Shell into a container: make sh SVC=app
	@if [ -z "$(SVC)" ]; then echo "Usage: make sh SVC=<service>  (or make sh-<service>)"; exit 1; fi
	$(COMPOSE) exec $(SVC) sh

up-%: setup
	$(COMPOSE) up -d $*

stop-%:
	$(COMPOSE) stop $*

restart-%:
	$(COMPOSE) restart $*

logs-%:
	$(COMPOSE) logs -f --tail=200 $*

sh-%:
	$(COMPOSE) exec $* sh

##@ Database

.PHONY: db-up db-shell db-dump db-restore db-reset
db-up: setup ## Start only Postgres (for local `make run`)
	$(COMPOSE) up -d --wait db

db-shell: ## psql into the database
	$(COMPOSE) exec db psql -U $(POSTGRES_USER) -d $(POSTGRES_DB)

db-dump: ## Dump database to $(BACKUP_DIR)/<db>-<timestamp>.sql.gz
	@mkdir -p $(BACKUP_DIR)
	@f=$(BACKUP_DIR)/$(POSTGRES_DB)-$$(date +%Y%m%d-%H%M%S).sql.gz; \
		$(COMPOSE) exec -T db pg_dump -U $(POSTGRES_USER) -d $(POSTGRES_DB) --clean --if-exists | gzip > $$f \
		&& echo "Saved $$f"

db-restore: ## Restore dump: make db-restore FILE=backups/x.sql.gz
	@if [ -z "$(FILE)" ] || [ ! -f "$(FILE)" ]; then echo "Usage: make db-restore FILE=path/to/dump.sql.gz"; exit 1; fi
	@read -p "Overwrite database '$(POSTGRES_DB)' with $(FILE)? [y/N] " a && [ "$$a" = y ]
	gunzip -c $(FILE) | $(COMPOSE) exec -T db psql -q -U $(POSTGRES_USER) -d $(POSTGRES_DB)

db-reset: ## DESTRUCTIVE: drop the DB volume and start a fresh Postgres
	@read -p "This deletes ALL data in volume ariseth-db-data. Continue? [y/N] " a && [ "$$a" = y ]
	$(COMPOSE) down -v
	$(COMPOSE) up -d --wait db

##@ Cleanup

.PHONY: clean prune-images
clean: ## Stop the stack and remove project images (volumes kept)
	$(COMPOSE) down --rmi local --remove-orphans

prune-images: ## Remove old ariseth-app tags (keeps latest and current TAG) + dangling images
	@docker images $(APP_IMAGE) --format '{{.Repository}}:{{.Tag}}' \
		| grep -v -e ':latest$$' -e ':$(TAG)$$' | xargs -r docker rmi
	docker image prune -f
