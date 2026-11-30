package fikv.ariseth.services;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import fikv.ariseth.repositories.DropboxConnectionRepository;

@Component
public class DropboxSyncScheduler {

	private static final Logger log = LoggerFactory.getLogger(DropboxSyncScheduler.class);

	private final DropboxConnectionRepository connections;
	private final DropboxSyncService sync;

	public DropboxSyncScheduler(DropboxConnectionRepository connections, DropboxSyncService sync) {
		this.connections = connections;
		this.sync = sync;
	}

	/** Default every 15 minutes. */
	@Scheduled(fixedDelayString = "${ariseth.dropbox.sync-interval-ms:900000}")
	public void run() {
		for (Long userId : connections.findAllUserIds()) {
			try {
				sync.syncForUserId(userId);
			} catch (Exception e) {
				log.warn("Dropbox sync failed for user {}: {}", userId, e.getMessage());
			}
		}
	}
}
