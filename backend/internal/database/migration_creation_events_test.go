package database

import (
	"testing"
	"yingce/backend/internal/model"
)

func TestMigrateCreationEvents(t *testing.T) {
	db, err := Open(Config{Driver: "sqlite", DSN: "file:creation-events-v120?mode=memory&cache=shared"})
	if err != nil {
		t.Fatal(err)
	}
	for _, migration := range schemaMigrations {
		if migration.version == 120 {
			for range 2 {
				if err := migration.apply(db); err != nil {
					t.Fatal(err)
				}
			}
		}
	}
	if !db.Migrator().HasTable(&model.CreationEvent{}) || !db.Migrator().HasIndex(&model.CreationEvent{}, "idx_creation_event_user_time") {
		t.Fatal("missing creation events schema")
	}
}
