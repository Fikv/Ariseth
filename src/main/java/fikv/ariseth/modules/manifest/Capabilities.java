package fikv.ariseth.modules.manifest;

import java.util.Set;

/** CoreService capabilities a module may request in module.yaml. */
public final class Capabilities {

	/** CoreService.CreateTask. */
	public static final String TASKS_CREATE = "tasks.create";

	/** CoreService.GetUserProfile (read-only). */
	public static final String USER_PROFILE_READ = "user.profile.read";

	public static final Set<String> KNOWN = Set.of(TASKS_CREATE, USER_PROFILE_READ);

	private Capabilities() {
	}
}
