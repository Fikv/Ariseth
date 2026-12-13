package fikv.ariseth.modules.runtime;

import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.stereotype.Component;

import fikv.ariseth.modules.discovery.DiscoveredModule;

/**
 * All modules that passed discovery, by id, with their live {@link ModuleHandle}. Rejected packages are
 * never registered, so an unknown id means "rejected or never installed".
 */
@Component
public class ModuleRegistry {

	private final Map<String, ModuleHandle> handles = new ConcurrentHashMap<>();

	/** Registers (or replaces) a module and returns its fresh handle in state STARTING. */
	public ModuleHandle register(DiscoveredModule module) {
		ModuleHandle h = new ModuleHandle(module);
		handles.put(module.id(), h);
		return h;
	}

	/** Removes a module (tests; the supervisor never unregisters at runtime). */
	public void remove(String id) {
		handles.remove(id);
	}

	public Optional<ModuleHandle> find(String id) {
		return id == null ? Optional.empty() : Optional.ofNullable(handles.get(id));
	}

	public Collection<ModuleHandle> all() {
		return List.copyOf(handles.values());
	}

	/** ACTIVE modules ordered by id. */
	public List<ModuleHandle> active() {
		return handles.values().stream()
				.filter(ModuleHandle::isActive)
				.sorted((a, b) -> a.id().compareTo(b.id()))
				.toList();
	}

	/** The module whose current module token equals {@code token} (constant-time per module). */
	public Optional<ModuleHandle> findByToken(String token) {
		if (token == null || token.isEmpty()) {
			return Optional.empty();
		}
		ModuleHandle found = null;
		for (ModuleHandle h : handles.values()) {
			if (h.tokenMatches(token)) {
				found = h;
			}
		}
		return Optional.ofNullable(found);
	}
}
