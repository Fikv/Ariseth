package fikv.ariseth.repositories;

import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.rest.core.annotation.RepositoryRestResource;

import fikv.ariseth.entities.DropboxAppSettings;

@RepositoryRestResource(exported = false)
public interface DropboxAppSettingsRepository extends JpaRepository<DropboxAppSettings, Long> {

	Optional<DropboxAppSettings> findByUserId(Long userId);
}
