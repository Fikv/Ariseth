package fikv.ariseth.controllers;

import java.util.Map;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.view.RedirectView;

import fikv.ariseth.configs.DropboxProperties;
import fikv.ariseth.dtos.DropboxConfigRequest;
import fikv.ariseth.dtos.DropboxConfigResponse;
import fikv.ariseth.dtos.DropboxStatusResponse;
import fikv.ariseth.dtos.DropboxSyncResponse;
import fikv.ariseth.services.DropboxAuthService;
import fikv.ariseth.services.DropboxSyncService;

@RestController
@RequestMapping("api/v1/integrations/dropbox")
public class DropboxController {

	private final DropboxAuthService auth;
	private final DropboxSyncService sync;
	private final DropboxProperties properties;

	public DropboxController(DropboxAuthService auth, DropboxSyncService sync, DropboxProperties properties) {
		this.auth = auth;
		this.sync = sync;
		this.properties = properties;
	}

	@GetMapping("/status")
	public DropboxStatusResponse status() {
		return auth.status();
	}

	@GetMapping("/config")
	public DropboxConfigResponse config() {
		return auth.getConfig();
	}

	@PutMapping("/config")
	public DropboxConfigResponse saveConfig(@RequestBody DropboxConfigRequest body) {
		return auth.saveConfig(body);
	}

	@GetMapping("/authorize")
	public Map<String, String> authorize() {
		return auth.authorizeUrl();
	}

	@GetMapping("/callback")
	public RedirectView callback(
			@RequestParam(required = false) String code,
			@RequestParam(required = false) String state,
			@RequestParam(required = false) String error
	) {
		if (error != null || code == null || state == null) {
			String reason = error != null ? error : "missing_code";
			return new RedirectView(properties.getFrontendRedirect() + "?dropbox=error&reason=" + reason);
		}
		return new RedirectView(auth.handleCallback(code, state));
	}

	@PostMapping("/sync")
	public DropboxSyncResponse syncNow() {
		return sync.syncMine();
	}

	@DeleteMapping
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void disconnect() {
		auth.disconnect();
	}
}
